/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type StaffCommissionRate } from "@prisma/client";
import { DateTime } from "luxon";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MonetizationEngine } from "./monetization-engine.service.js";

type StaffRow = { id: string; displayName: string; isActive: boolean };
type CountRow = { staffId: string; status: string; count: number };
type ValueRow = {
  staffId: string;
  currency: string;
  basisPoints: number | null;
  count: number;
  value: Prisma.Decimal;
};

import {
  staffFinancialReport,
  type StaffFinancialRow,
} from "./staff-financial-report.js";

@Injectable()
export class StaffPerformanceService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly engine: MonetizationEngine,
  ) {}

  async recordRate(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    input: { basisPoints: number; reason: string; requestId: string },
  ): Promise<StaffCommissionRate> {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const { basisPoints, requestId } = input;
    const reason = input.reason.trim();
    if (
      !Number.isInteger(basisPoints) ||
      basisPoints < 0 ||
      basisPoints > 10000 ||
      !reason ||
      reason.length > 500 ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(requestId)
    )
      throw new BadRequestException("Invalid commission rate");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["staff-commission-request", businessId, requestId]),
        );
        const previous = await tx.staffCommissionRate.findUnique({
          where: { businessId_requestId: { businessId, requestId } },
        });
        if (previous) {
          if (
            previous.staffId !== staffId ||
            previous.actorId !== user.id ||
            previous.basisPoints !== basisPoints ||
            previous.reason !== reason
          )
            throw new ConflictException(
              "Commission rate request ID already used",
            );
          return previous;
        }
        const rows: Array<{ id: string }> = await tx.$queryRawUnsafe(
          'SELECT id FROM "Staff" WHERE "businessId" = $1 AND id = $2 AND "isActive" FOR UPDATE',
          businessId,
          staffId,
        );
        if (!rows.length)
          throw new NotFoundException("Active staff member not found");
        const latest = await tx.staffCommissionRate.findFirst({
          where: { businessId, staffId },
          orderBy: [{ effectiveAt: "desc" }, { id: "desc" }],
          select: { effectiveAt: true },
        });
        const effectiveAt = new Date(
          Math.max(Date.now(), (latest?.effectiveAt.getTime() ?? 0) + 1),
        );
        return tx.staffCommissionRate.create({
          data: {
            businessId,
            staffId,
            actorId: user.id,
            basisPoints,
            reason,
            requestId,
            effectiveAt,
          },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async report(user: AuthenticatedUser, businessId: string, month?: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (
      month !== undefined &&
      (typeof month !== "string" || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(month))
    )
      throw new BadRequestException("Invalid reporting month");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        });
        if (!tenant) throw new NotFoundException("Business not found");
        let canManage = true;
        try {
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "financial:manage",
            tx,
          );
        } catch (error) {
          if (!(error instanceof ForbiddenException)) throw error;
          canManage = false;
        }
        const zone: string = tenant.timezone;
        const local = month
          ? DateTime.fromISO(`${month}-01`, { zone })
          : DateTime.now().setZone(zone);
        if (!local.isValid)
          throw new BadRequestException("Invalid reporting month or timezone");
        const start = local.startOf("month");
        const bounds = [
          businessId,
          start.toJSDate(),
          start.plus({ months: 1 }).toJSDate(),
        ] as const;
        const [staff, counts, values, rates, financial]: [
          StaffRow[],
          CountRow[],
          ValueRow[],
          StaffCommissionRate[],
          StaffFinancialRow[],
        ] = await Promise.all([
          tx.staff.findMany({
            where: { businessId },
            orderBy: [
              { isActive: "desc" },
              { displayName: "asc" },
              { id: "asc" },
            ],
            select: { id: true, displayName: true, isActive: true },
          }),
          tx.$queryRawUnsafe(
            `SELECT a."staffId", a.status::text AS status, count(*)::int AS count
           FROM "Appointment" a
           WHERE a."businessId" = $1 AND a."staffId" IS NOT NULL
             AND a."startsAt" >= $2 AND a."startsAt" < $3
           GROUP BY a."staffId", a.status`,
            ...bounds,
          ),
          tx.$queryRawUnsafe(
            `SELECT a."staffId", a.currency, rate."basisPoints",
                  count(*)::int AS count, a.price AS value
           FROM "Appointment" a
           LEFT JOIN LATERAL (
             SELECT r."basisPoints" FROM "StaffCommissionRate" r
             WHERE r."businessId" = a."businessId" AND r."staffId" = a."staffId"
               AND r."effectiveAt" <= COALESCE(a."completedAt", a."startsAt")
             ORDER BY r."effectiveAt" DESC, r.id DESC LIMIT 1
           ) rate ON true
           WHERE a."businessId" = $1 AND a."staffId" IS NOT NULL AND a.status = 'COMPLETED'
             AND COALESCE(a."completedAt", a."startsAt") >= $2
             AND COALESCE(a."completedAt", a."startsAt") < $3
           GROUP BY a."staffId", a.currency, rate."basisPoints", a.price`,
            ...bounds,
          ),
          tx.$queryRawUnsafe(
            `SELECT DISTINCT ON ("staffId") * FROM "StaffCommissionRate"
           WHERE "businessId" = $1 ORDER BY "staffId", "effectiveAt" DESC, id DESC`,
            businessId,
          ),
          staffFinancialReport(tx, ...bounds, true),
        ]);
        const rows = staff.map((member) => {
          const activity = counts.filter((row) => row.staffId === member.id);
          const completed = values.filter((row) => row.staffId === member.id);
          const currentRate =
            rates.find((rate) => rate.staffId === member.id) ?? null;
          const earnings = new Map<
            string,
            { serviceValue: bigint; preview: bigint; withoutRate: number }
          >();
          for (const value of completed) {
            const digits =
              new Intl.NumberFormat("en", {
                style: "currency",
                currency: value.currency,
              }).resolvedOptions().maximumFractionDigits ?? 2;
            const scaled = value.value.mul(10 ** digits);
            if (!scaled.isInteger() || scaled.lt(0))
              throw new ConflictException(
                "Completed service values do not match currency precision",
              );
            const subtotal = BigInt(scaled.toFixed(0));
            const previous = earnings.get(value.currency) ?? {
              serviceValue: 0n,
              preview: 0n,
              withoutRate: 0,
            };
            previous.serviceValue += subtotal * BigInt(value.count);
            if (value.basisPoints === null) previous.withoutRate += value.count;
            else
              previous.preview +=
                this.engine.commission(
                  { amountMinor: subtotal, currency: value.currency },
                  {
                    fixedMinor: 0n,
                    percentageBasisPoints: BigInt(value.basisPoints),
                  },
                ).amountMinor * BigInt(value.count);
            earnings.set(value.currency, previous);
          }
          return {
            staffId: member.id,
            name: member.displayName,
            isActive: member.isActive,
            scheduled: activity.reduce((sum, row) => sum + row.count, 0),
            completed: completed.reduce((sum, row) => sum + row.count, 0),
            cancelled:
              activity.find((row) => row.status === "CANCELLED")?.count ?? 0,
            noShow:
              activity.find((row) => row.status === "NO_SHOW")?.count ?? 0,
            currentRate,
            posted: financial.filter((row) => row.staffId === member.id),
            totals: [...earnings.entries()]
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([currency, info]) => ({
                currency,
                completedServiceMinor: info.serviceValue.toString(),
                commissionPreviewMinor: info.preview.toString(),
                withoutRate: info.withoutRate,
              })),
          };
        });
        return {
          businessId,
          month: start.toFormat("yyyy-MM"),
          timezone: zone,
          canManage,
          rows,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
}
