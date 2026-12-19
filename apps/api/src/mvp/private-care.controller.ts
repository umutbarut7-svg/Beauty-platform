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
import {
  Equals,
  IsBoolean,
  IsDateString,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaClient } from "@prisma/client";
import { assertMvpEnabled } from "./providers/provider-config.js";

class Area {
  @IsIn(["hair", "skin", "nail"]) area!: "hair" | "skin" | "nail";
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
  private access(user: AuthenticatedUser, change?: Save | Existing | Progress) {
    assertMvpEnabled();
    const ownerId = user.id;
    return this.db.$transaction(async (tx) => {
      const active = await tx.$queryRaw<
        { id: string }[]
      >`SELECT "id" FROM "User" WHERE "id"=${ownerId} AND "accountDeletedAt" IS NULL FOR UPDATE`;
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
