/* eslint-disable @typescript-eslint/consistent-type-imports */
import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { MonetizationService } from "./monetization.service.js";

const idPattern = /^[A-Za-z0-9_-]{1,128}$/;
type Payment = {
  method: "CASH" | "BANK_TRANSFER";
  reference: string;
  actorId: string;
  drawerId: string | null;
  createdAt: string;
};
type Earning = {
  id: string;
  businessId: string;
  staffId: string;
  appointmentId: string | null;
  rateId: string | null;
  basisPoints: number | null;
  currency: string;
  amountMinor: string;
  reason: string;
  actorId: string;
  createdAt: Date;
  payment: Payment | null;
};
const ledger = `SELECT e.id,e."businessId",e."staffId",e."appointmentId",e."rateId",e."basisPoints",
  e.currency,e."amountMinor"::text,e.reason,e."actorId",e."createdAt",
  CASE WHEN p."earningId" IS NOT NULL THEN
    json_build_object('method',p.method,'reference',p.reference,'actorId',p."actorId",'drawerId',p."drawerId",'createdAt',p."createdAt" AT TIME ZONE 'UTC')
  END AS payment
  FROM "StaffEarning" e LEFT JOIN "StaffEarningPayment" p
    ON p."businessId"=e."businessId" AND p."earningId"=e.id
  WHERE e."businessId"=$1 AND e."staffId"=$2`;

@Injectable()
export class StaffEarningsService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly engine: MonetizationEngine,
    private readonly cash: MonetizationService,
  ) {}

  async history(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    after?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (
      after !== undefined &&
      (typeof after !== "string" || !idPattern.test(after))
    )
      throw new BadRequestException("Invalid earnings cursor");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const staff = await tx.staff.findFirst({
          where: { businessId, id: staffId },
          select: { id: true },
        });
        if (!staff) throw new NotFoundException("Staff member not found");
        const business = await tx.business.findUniqueOrThrow({
          where: { id: businessId },
          select: { currency: true },
        });
        const anchor = after
          ? await this.find(tx, businessId, staffId, after)
          : null;
        const rows: Earning[] = await tx.$queryRawUnsafe(
          ledger +
            ' AND ($3::timestamp IS NULL OR (e."createdAt",e.id) < ($3::timestamp,$4::text)) ORDER BY e."createdAt" DESC,e.id DESC LIMIT 21',
          businessId,
          staffId,
          anchor?.createdAt.toISOString().slice(0, -1) ?? null,
          anchor?.id ?? null,
        );
        const candidates: Array<{
          id: string;
          label: string;
          completedAt: Date;
        }> = after
          ? []
          : await tx.$queryRawUnsafe(
              `SELECT a.id,s.name AS label,COALESCE(a."completedAt",a."startsAt") AS "completedAt"
         FROM "Appointment" a JOIN "Service" s ON s.id=a."serviceId" AND s."businessId"=a."businessId"
         JOIN LATERAL (SELECT r."basisPoints" FROM "StaffCommissionRate" r
           WHERE r."businessId"=a."businessId" AND r."staffId"=a."staffId"
           AND r."effectiveAt"<=COALESCE(a."completedAt",a."startsAt")
           ORDER BY r."effectiveAt" DESC,r.id DESC LIMIT 1) rate ON rate."basisPoints">0
         WHERE a."businessId"=$1 AND a."staffId"=$2 AND a.status='COMPLETED' AND a.price>0
           AND COALESCE(a."completedAt",a."startsAt")<=CURRENT_TIMESTAMP
           AND NOT EXISTS(SELECT 1 FROM "StaffEarning" e WHERE e."businessId"=$1 AND e."appointmentId"=a.id)
         ORDER BY "completedAt" DESC,a.id DESC LIMIT 20`,
              businessId,
              staffId,
            );
        return {
          businessId,
          staffId,
          currency: business.currency as string,
          candidates,
          items: rows.slice(0, 20),
          nextCursor: rows.length > 20 ? rows[19]!.id : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async commission(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    appointmentId: string,
    expectedCurrency?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const [appointment]: Array<{
          price: Prisma.Decimal;
          currency: string;
          at: Date;
        }> = await tx.$queryRawUnsafe(
          `SELECT price,currency,COALESCE("completedAt","startsAt") AS at FROM "Appointment"
         WHERE "businessId"=$1 AND "staffId"=$2 AND id=$3 AND status='COMPLETED' FOR UPDATE`,
          businessId,
          staffId,
          appointmentId,
        );
        if (!appointment)
          throw new NotFoundException("Completed staff appointment not found");
        const [previous]: Earning[] = await tx.$queryRawUnsafe(
          ledger + ' AND e."appointmentId"=$3',
          businessId,
          staffId,
          appointmentId,
        );
        if (
          expectedCurrency !== undefined &&
          (appointment.currency !== expectedCurrency ||
            (previous && previous.currency !== expectedCurrency))
        )
          throw new ConflictException("Commission currency changed");
        if (previous) return previous;
        if (appointment.at > new Date())
          throw new ConflictException(
            "Appointment completion is in the future",
          );
        const rate = await tx.staffCommissionRate.findFirst({
          where: { businessId, staffId, effectiveAt: { lte: appointment.at } },
          orderBy: [{ effectiveAt: "desc" }, { id: "desc" }],
        });
        if (!rate?.basisPoints)
          throw new ConflictException(
            "No positive commission rate at completion",
          );
        const scale =
          new Intl.NumberFormat("en", {
            style: "currency",
            currency: appointment.currency,
          }).resolvedOptions().maximumFractionDigits ?? 2;
        const scaled = appointment.price.mul(10 ** scale);
        if (!scaled.isInteger() || scaled.lte(0))
          throw new ConflictException("Invalid service precision");
        const serviceMinor = BigInt(scaled.toFixed(0));
        const amount = this.engine.commission(
          { currency: appointment.currency, amountMinor: serviceMinor },
          { fixedMinor: 0n, percentageBasisPoints: BigInt(rate.basisPoints) },
        ).amountMinor;
        if (amount <= 0n)
          throw new ConflictException("Commission rounds to zero");
        const id = randomUUID();
        await tx.$executeRawUnsafe(
          `INSERT INTO "StaffEarning" (id,"businessId","staffId","appointmentId","rateId","basisPoints","serviceMinor",currency,"amountMinor",reason,"actorId")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'Tamamlanan hizmet komisyonu',$10)`,
          id,
          businessId,
          staffId,
          appointmentId,
          rate.id,
          rate.basisPoints,
          serviceMinor,
          appointment.currency,
          amount,
          user.id,
        );
        return this.find(tx, businessId, staffId, id);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async bonus(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    input: {
      amountMinor: string;
      currency: string;
      reason: string;
      requestId: string;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const reason = input.reason.trim();
    if (
      !reason ||
      reason.length > 500 ||
      !/^[1-9]\d{0,17}$/.test(input.amountMinor) ||
      !idPattern.test(input.requestId)
    )
      throw new BadRequestException("Invalid bonus");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.lock(tx, ["staff-bonus", businessId, input.requestId]);
        const [previous]: Array<{
          id: string;
          staffId: string;
          currency: string;
          amountMinor: bigint;
          reason: string;
          actorId: string;
        }> = await tx.$queryRawUnsafe(
          'SELECT id,"staffId",currency,"amountMinor",reason,"actorId" FROM "StaffEarning" WHERE "businessId"=$1 AND "requestId"=$2',
          businessId,
          input.requestId,
        );
        const amount = BigInt(input.amountMinor);
        if (previous) {
          if (
            previous.staffId !== staffId ||
            previous.currency !== input.currency ||
            previous.amountMinor !== amount ||
            previous.reason !== reason ||
            previous.actorId !== user.id
          )
            throw new ConflictException("Bonus request ID already used");
          return this.find(tx, businessId, staffId, previous.id);
        }
        const staff: unknown[] = await tx.$queryRawUnsafe(
          'SELECT id FROM "Staff" WHERE "businessId"=$1 AND id=$2 AND "isActive" FOR UPDATE',
          businessId,
          staffId,
        );
        if (!staff.length)
          throw new NotFoundException("Active staff member not found");
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { currency: true },
        });
        if (business?.currency !== input.currency)
          throw new ConflictException("Business currency changed");
        const id = randomUUID();
        await tx.$executeRawUnsafe(
          `INSERT INTO "StaffEarning" (id,"businessId","staffId","requestId",currency,"amountMinor",reason,"actorId")
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          id,
          businessId,
          staffId,
          input.requestId,
          input.currency,
          amount,
          reason,
          user.id,
        );
        return this.find(tx, businessId, staffId, id);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async payment(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    earningId: string,
    input: { method: Payment["method"]; reference: string },
    expected?: { currency: string; amountMinor: string },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const reference = input.reference.trim().toUpperCase();
    if (
      !reference ||
      reference.length > 128 ||
      !["CASH", "BANK_TRANSFER"].includes(input.method)
    )
      throw new BadRequestException("Invalid payment evidence");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          'SELECT id FROM "StaffEarning" WHERE "businessId"=$1 AND "staffId"=$2 AND id=$3 FOR UPDATE',
          businessId,
          staffId,
          earningId,
        );
        const earning = await this.find(tx, businessId, staffId, earningId);
        if (
          expected &&
          (earning.currency !== expected.currency ||
            earning.amountMinor !== expected.amountMinor)
        )
          throw new ConflictException(
            "Staff payment amount or currency changed",
          );
        if (earning.payment) {
          if (
            earning.payment.method === input.method &&
            earning.payment.reference === reference &&
            earning.payment.actorId === user.id
          )
            return earning;
          throw new ConflictException("Staff earning is already paid");
        }
        await this.lock(tx, [
          "staff-payment-reference",
          businessId,
          input.method,
          reference,
        ]);
        const duplicate: unknown[] = await tx.$queryRawUnsafe(
          'SELECT 1 FROM "StaffEarningPayment" WHERE "businessId"=$1 AND method=$2 AND reference=$3',
          businessId,
          input.method,
          reference,
        );
        if (duplicate.length)
          throw new ConflictException("Payment reference already used");
        const drawer =
          input.method === "CASH"
            ? await this.cash.recordStaffCashPayment(
                tx,
                businessId,
                earning.currency,
                BigInt(earning.amountMinor),
                user.id,
                earningId,
              )
            : null;
        await tx.$executeRawUnsafe(
          `INSERT INTO "StaffEarningPayment" ("businessId","earningId",method,reference,"actorId","drawerId")
        VALUES ($1,$2,$3,$4,$5,$6)`,
          businessId,
          earningId,
          input.method,
          reference,
          user.id,
          drawer?.id ?? null,
        );
        return this.find(tx, businessId, staffId, earningId);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async find(
    tx: PrismaService,
    businessId: string,
    staffId: string,
    id: string,
  ) {
    const [row]: Earning[] = await tx.$queryRawUnsafe(
      ledger + " AND e.id=$3",
      businessId,
      staffId,
      id,
    );
    if (!row) throw new NotFoundException("Staff earning not found");
    return row;
  }

  private lock(tx: PrismaService, key: string[]) {
    return tx.$queryRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      JSON.stringify(key),
    );
  }
}
