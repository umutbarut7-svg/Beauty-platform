/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { type OperatingExpense } from "@prisma/client";
import { IsIn, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { DateTime } from "luxon";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";

const categories = [
  "RENT",
  "UTILITIES",
  "SUPPLIES",
  "SERVICES",
  "OTHER",
] as const;
class ExpenseNoteDto {
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{7,79}$/) requestId!: string;
  @IsString() @MinLength(1) @MaxLength(300) @Matches(/\S/) memo!: string;
}
class CreateExpenseDto extends ExpenseNoteDto {
  @IsIn(categories) category!: (typeof categories)[number];
  @IsString() @Matches(/^\d{4}-\d{2}-\d{2}$/) day!: string;
  @IsString() @Matches(/^[1-9]\d{0,13}$/) amountMinor!: string;
}
const expose = (row: OperatingExpense) => ({
  id: row.id,
  businessId: row.businessId,
  category: row.category,
  day: row.day,
  currency: row.currency,
  amountMinor: row.amountMinor.toString(),
  memo: row.memo,
  reversalOfId: row.reversalOfId,
});

@Injectable()
export class OperatingExpensesService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  async list(
    user: AuthenticatedUser,
    businessId: string,
    day: string,
    after?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    this.validateDay(day, "UTC");
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[a-z0-9]{8,48}$/.test(after))
    ) {
      throw new BadRequestException("Invalid expense cursor");
    }
    const records = await this.db.operatingExpense.findMany({
      where: { businessId, day, ...(after ? { id: { gt: after } } : {}) },
      include: { reversals: { select: { id: true }, take: 1 } },
      orderBy: { id: "asc" },
      take: 101,
    });
    const page = records.slice(0, 100);
    return {
      businessId,
      day,
      records: page.map((row) => ({
        ...expose(row),
        reversed: row.reversals.length > 0,
      })),
      nextCursor: records.length > 100 ? (page.at(-1)?.id ?? null) : null,
    };
  }

  async write(
    user: AuthenticatedUser,
    businessId: string,
    dto: ExpenseNoteDto,
    entry:
      | { category: string; day: string; amountMinor: string }
      | { reversalOfId: string },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `operating-expenses:${businessId}`,
      );
      const tenant = await tx.business.findUnique({
        where: { id: businessId },
        select: { timezone: true, currency: true },
      });
      if (!tenant) throw new NotFoundException("Business not found");
      const isReversal = "reversalOfId" in entry;
      const original = isReversal
        ? await tx.operatingExpense.findFirst({
            where: { id: entry.reversalOfId, businessId, reversalOfId: null },
          })
        : null;
      if (isReversal && !original)
        throw new NotFoundException("Expense not found");
      if (!original && tenant.currency !== "TRY")
        throw new BadRequestException("Expense currency is unavailable");
      const memo = dto.memo.trim();
      const prior = await tx.operatingExpense.findUnique({
        where: {
          businessId_requestId: { businessId, requestId: dto.requestId },
        },
      });
      if (prior) {
        const same =
          prior.memo === memo &&
          prior.actorId === user.id &&
          (isReversal
            ? prior.reversalOfId === entry.reversalOfId
            : prior.reversalOfId === null &&
              prior.day === entry.day &&
              prior.category === entry.category &&
              prior.amountMinor.toString() === entry.amountMinor);
        if (!same) throw new ConflictException("Expense request already used");
        return expose(prior);
      }
      const today = DateTime.now().setZone(tenant.timezone);
      const day = isReversal ? today.toISODate() : entry.day;
      if (!day) throw new BadRequestException("Invalid business timezone");
      const local = this.validateDay(day, tenant.timezone);
      if (local > today.endOf("day"))
        throw new BadRequestException("Expense date is in the future");
      if (
        isReversal &&
        (await tx.operatingExpense.findFirst({
          where: { businessId, reversalOfId: entry.reversalOfId },
        }))
      )
        throw new ConflictException("Expense already reversed");
      const row = await tx.operatingExpense.create({
        data: {
          businessId,
          requestId: dto.requestId,
          memo,
          actorId: user.id,
          currency: "TRY",
          day,
          category: isReversal ? original!.category : entry.category,
          amountMinor: isReversal
            ? original!.amountMinor
            : BigInt(entry.amountMinor),
          reversalOfId: isReversal ? entry.reversalOfId : null,
        },
      });
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          action: isReversal
            ? "financial.operating_expense.reversed"
            : "financial.operating_expense.recorded",
          resourceType: "OperatingExpense",
          resourceId: row.id,
          result: "SUCCEEDED",
        },
        tx,
      );
      return expose(row);
    });
  }

  private validateDay(day: string, timezone: string) {
    if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day))
      throw new BadRequestException("Invalid expense day");
    const date = DateTime.fromISO(day, { zone: timezone });
    if (!date.isValid || date.toISODate() !== day)
      throw new BadRequestException("Invalid expense day");
    return date;
  }
}

@Controller("businesses/:businessId/financial/operating-expenses")
export class OperatingExpensesController {
  constructor(private readonly service: OperatingExpensesService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query("day") day: string,
    @Query("after") after?: string,
  ) {
    return this.service.list(user, businessId, day, after);
  }
  @Post()
  @Header("Cache-Control", "no-store")
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.service.write(user, businessId, dto, dto);
  }
  @Post(":expenseId/reverse")
  @Header("Cache-Control", "no-store")
  reverse(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("expenseId", ResourceIdPipe) expenseId: string,
    @Body() dto: ExpenseNoteDto,
  ) {
    return this.service.write(user, businessId, dto, {
      reversalOfId: expenseId,
    });
  }
}
