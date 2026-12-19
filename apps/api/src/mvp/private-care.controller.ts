import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  Post,
} from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { Type } from "class-transformer";
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Max,
  Min,
  ValidateNested,
  ValidateIf,
} from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { VisualArea } from "@beauty-platform/types";
import { assertMvpEnabled, photoPolicy } from "./providers/provider-config.js";
import { validateVisualPlan } from "./providers/openai-beauty.provider.js";
import { consentPolicy } from "./visual.service.js";

class Area {
  @IsIn(["hair", "skin", "nail"]) area!: "hair" | "skin" | "nail";
}
class VisualCareSource {
  @IsIn(["HAIR", "SKIN", "NAIL"]) area!: VisualArea;
  @Matches(/^[A-Za-z0-9_-]{1,64}$/) sessionId!: string;
  @IsInt() @Min(1) @Max(3) attempts!: number;
  @IsDateString({ strict: true }) @MaxLength(40) expiresAt!: string;
  @IsString() @Matches(/\S/) @MaxLength(220) step!: string;
}
class Save extends Area {
  @ValidateIf((_, v) => v !== null) @IsUUID("4") revision!: string | null;
  @Equals(true) accepted!: boolean;
  @Equals("care-v1") notice!: string;
  @IsString() @Matches(/\S/) @MaxLength(120) goal!: string;
  @IsString() @Matches(/\S/) @MaxLength(220) step!: string;
  @Matches(/^20\d{2}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  date!: string;
  @IsIn([-1, 0, 1, 7, 14, 28]) interval!: number;
  @IsBoolean() remind!: boolean;
  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => VisualCareSource)
  source?: VisualCareSource;
}
class Existing extends Area {
  @IsUUID("4") revision!: string;
}
class Progress extends Existing {
  @Matches(/^20\d{2}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  day!: string;
  @IsBoolean() done!: boolean;
}
const select = {
  area: true,
  revision: true,
  goal: true,
  step: true,
  date: true,
  interval: true,
  remind: true,
  completed: true,
  notice: true,
} as const;
export function scheduled(start: string, interval: number, day: string) {
  if (day < start) return false;
  if (interval === 0) return day === start;
  if (interval > 0)
    return (Date.parse(day) - Date.parse(start)) % (interval * 86400000) === 0;
  const d = new Date(day);
  const last = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return d.getUTCDate() === Math.min(last, new Date(start).getUTCDate());
}
@Controller("mvp/v1/private-care")
export class PrivateCareController {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaClient) {}
  // Uses the same lock as visual analysis finalization, consent withdrawal,
  // photo maintenance and account deletion. The account row is already locked
  // by access(), in the same order as account deletion. No source data is stored.
  private async assertCareSource(
    tx: Prisma.TransactionClient,
    ownerId: string,
    area: Area["area"],
    source: VisualCareSource,
  ) {
    const unavailable = () => new ConflictException("CARE_SOURCE_UNAVAILABLE");
    if (
      !source ||
      !["HAIR", "SKIN", "NAIL"].includes(source.area) ||
      source.area.toLowerCase() !== area ||
      typeof source.sessionId !== "string" ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(source.sessionId) ||
      !Number.isInteger(source.attempts) ||
      source.attempts < 1 ||
      source.attempts > 3 ||
      typeof source.expiresAt !== "string" ||
      !Number.isFinite(Date.parse(source.expiresAt)) ||
      typeof source.step !== "string" ||
      !source.step.trim() ||
      source.step.length > 220
    )
      throw unavailable();

    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"mvp-photo:" + ownerId}))::text`;
    const policy = photoPolicy(source.area);
    const now = new Date();
    if (!policy || Date.parse(source.expiresAt) <= now.getTime())
      throw unavailable();
    const row = await tx.mvpPhotoAnalysis.findFirst({
      where: {
        id: source.sessionId,
        ownerId,
        status: "PLAN",
        provider: "OPENAI",
        model: { not: null },
        attempts: source.attempts,
        expiresAt: { equals: new Date(source.expiresAt), gt: now },
        output: { not: Prisma.AnyNull },
        photo: {
          ownerId,
          deletedAt: null,
          revokedAt: null,
          expiresAt: { gt: now },
          consent: {
            ownerId,
            revokedAt: null,
            expiresAt: { gt: now },
            ...consentPolicy(policy, source.area),
          },
        },
      },
      select: {
        output: true,
        expiresAt: true,
        photo: {
          select: { expiresAt: true, consent: { select: { expiresAt: true } } },
        },
      },
    });
    if (!row) throw unavailable();
    let report;
    try {
      report = validateVisualPlan(row.output, source.area);
    } catch {
      throw unavailable();
    }
    if (
      report.status !== "PLAN" ||
      !report.steps.includes(source.step) ||
      Math.min(
        row.expiresAt.getTime(),
        row.photo.expiresAt.getTime(),
        row.photo.consent.expiresAt.getTime(),
      ) <= Date.now()
    )
      throw unavailable();
  }
  private access(user: AuthenticatedUser, change?: Save | Existing | Progress) {
    assertMvpEnabled();
    const ownerId = user.id;
    return this.db.$transaction(async (tx) => {
      // Serializes account deletion and care writes without blocking unrelated
      // photo foreign-key checks while we acquire the photo advisory lock.
      const active = await tx.$queryRaw<
        { id: string }[]
      >`SELECT "id" FROM "User" WHERE "id"=${ownerId} AND "accountDeletedAt" IS NULL FOR NO KEY UPDATE`;
      if (!active.length) throw new ForbiddenException();
      const plans = tx.privateCarePlan;
      if (change) {
        const { area, revision } = change;
        const where = { ownerId_area: { ownerId, area } };
        const row = await plans.findUnique({ where });
        if ((row?.revision ?? null) !== revision)
          throw new ConflictException("CARE_CHANGED");
        if ("accepted" in change) {
          if (change.accepted !== true || change.notice !== "care-v1")
            throw new ForbiddenException();
          if (change.source !== undefined)
            await this.assertCareSource(tx, ownerId, area, change.source);
          const { goal, step, interval, date, remind, notice } = change;
          const data = {
            goal: goal.trim(),
            step: step.trim(),
            interval,
            date,
            remind,
            notice,
            revision: randomUUID(),
          };
          if (row) await plans.update({ where, data });
          else await plans.create({ data: { ...data, ownerId, area } });
        } else if (row && "done" in change) {
          const { day, done } = change;
          if (
            Date.parse(day) > Date.now() + 14 * 3600000 ||
            (done && !scheduled(row.date, row.interval, day))
          )
            throw new BadRequestException("CARE_DATE");
          const completed = row.completed.filter((d) => d !== day);
          if (done) completed.push(day);
          await plans.update({
            where,
            data: {
              revision: randomUUID(),
              completed: completed.sort().slice(-366),
            },
          });
        } else if (row) await plans.delete({ where });
      }
      return plans.findMany({ where: { ownerId }, select });
    });
  }
  @Get()
  @Header("Cache-Control", "private, no-store")
  read(@CurrentUser() user: AuthenticatedUser) {
    return this.access(user);
  }
  @Post("save")
  @Header("Cache-Control", "private, no-store")
  save(@CurrentUser() user: AuthenticatedUser, @Body() data: Save) {
    return this.access(user, data);
  }
  @Post("progress")
  @Header("Cache-Control", "private, no-store")
  progress(@CurrentUser() user: AuthenticatedUser, @Body() data: Progress) {
    return this.access(user, data);
  }
  @Post("remove")
  @Header("Cache-Control", "private, no-store")
  remove(@CurrentUser() user: AuthenticatedUser, @Body() data: Existing) {
    return this.access(user, data);
  }
}
