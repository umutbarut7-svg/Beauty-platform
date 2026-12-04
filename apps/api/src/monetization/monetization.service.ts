/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  Prisma,
  type CashShift,
  type FinancialLedgerEntry,
} from "@prisma/client";
import { createHash } from "node:crypto";
import { inventoryEnabled } from "../inventory/inventory-policy.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { GlobalizationEngine } from "../globalization/globalization-engine.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { requestContext } from "../infrastructure/request-context.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import type {
  AppointmentTender,
  TicketProductDto,
} from "./monetization.dto.js";
import type { SubscriptionStatus } from "./monetization.types.js";
@Injectable()
export class MonetizationService {
  private readonly logger = new Logger(MonetizationService.name);
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
    private readonly engine: MonetizationEngine,
    private readonly globalization: GlobalizationEngine,
  ) {}
  async plans(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const profile = await this.db.tenantGlobalizationProfile.findFirst({
      where: { businessId },
      select: { marketId: true },
    });
    if (!profile)
      throw new NotFoundException("Tenant market is not configured");
    return this.db.monetizationPlan.findMany({
      where: { marketId: profile.marketId, status: "ACTIVE" },
      include: {
        versions: {
          where: { status: "ACTIVE" },
          orderBy: { version: "desc" },
          take: 1,
          include: { entitlements: true, prices: true },
        },
      },
    });
  }
  async subscription(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    return this.db.monetizationSubscription.findFirst({
      where: { businessId },
      include: { planVersion: { include: { entitlements: true } } },
    });
  }
  async transitionSubscription(
    user: AuthenticatedUser,
    businessId: string,
    subscriptionId: string,
    next: SubscriptionStatus,
    reason: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `subscription:${businessId}:${subscriptionId}`,
      );
      const current = await tx.monetizationSubscription.findFirst({
        where: { id: subscriptionId, businessId },
      });
      if (!current) throw new NotFoundException("Subscription not found");
      this.engine.transition(current.status, next);
      const updated = await tx.monetizationSubscription.update({
        where: { id: current.id },
        data: {
          status: next,
          version: { increment: 1 },
          ...(next === "CANCELLED" ? { cancelledAt: new Date() } : {}),
        },
      });
      await tx.subscriptionChange.create({
        data: {
          businessId,
          subscriptionId,
          fromStatus: current.status,
          toStatus: next,
          reason,
          actorId: user.id,
        },
      });
      await this.audit.record({
        businessId,
        actorId: user.id,
        actorType: user.role,
        action: "financial.subscription_transition",
        resourceType: "MonetizationSubscription",
        resourceId: subscriptionId,
        result: "SUCCEEDED",
        metadata: { fromStatus: current.status, toStatus: next, reason },
      });
      return updated;
    });
  }
  async assertEntitlement(businessId: string, key: string, requested = 1n) {
    const subscription = await this.db.monetizationSubscription.findFirst({
      where: { businessId, status: { in: ["TRIAL", "ACTIVE"] } },
      include: {
        planVersion: { include: { entitlements: { where: { key } } } },
      },
    });
    const entitlement = subscription?.planVersion.entitlements[0];
    if (!entitlement) throw new ConflictException("Entitlement is unavailable");
    if (
      entitlement.limitValue !== null &&
      BigInt(entitlement.limitValue) < requested
    )
      throw new ConflictException("Entitlement limit exceeded");
    return entitlement;
  }
  async ingestUsage(
    user: AuthenticatedUser,
    businessId: string,
    input: {
      marketId: string;
      metric: string;
      quantity: bigint;
      source: string;
      idempotencyKey: string;
      occurredAt: Date;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (input.quantity <= 0n)
      throw new BadRequestException("Usage quantity must be positive");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `usage:${businessId}:${input.idempotencyKey}`,
      );
      const prior = await tx.monetizationUsageRecord.findFirst({
        where: { businessId, idempotencyKey: input.idempotencyKey },
      });
      if (prior) {
        this.logger.log({
          event: "financial_idempotent_replay",
          businessId,
          operation: "usage",
          correlationId: requestContext.get()?.requestId,
        });
        return prior;
      }
      return tx.monetizationUsageRecord.create({
        data: {
          businessId,
          ...input,
          correlationId: requestContext.get()?.requestId,
        },
      });
    });
  }
  async createLedgerEntry(
    user: AuthenticatedUser,
    businessId: string,
    input: {
      type: string;
      amountMinor: bigint;
      currency: string;
      revenueStream?: string;
      sourceType: string;
      sourceId: string;
      idempotencyKey: string;
      reason: string;
      reversalOfId?: string;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    this.globalization.money(input.amountMinor, input.currency);
    if (input.amountMinor <= 0n)
      throw new BadRequestException("Ledger amount must be positive");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `ledger:${businessId}:${input.idempotencyKey}`,
      );
      const prior = await tx.financialLedgerEntry.findFirst({
        where: { businessId, idempotencyKey: input.idempotencyKey },
      });
      if (prior) return prior;
      const entry = await tx.financialLedgerEntry.create({
        data: {
          businessId,
          ...input,
          actorId: user.id,
          correlationId: requestContext.get()?.requestId,
        },
      });
      await this.audit.record({
        businessId,
        actorId: user.id,
        actorType: user.role,
        action: "financial.ledger_entry_created",
        resourceType: "FinancialLedgerEntry",
        resourceId: entry.id,
        result: "SUCCEEDED",
        metadata: {
          type: input.type,
          reason: input.reason,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
        },
      });
      return entry;
    });
  }
  async refund(
    user: AuthenticatedUser,
    businessId: string,
    input: {
      originalEntryId: string;
      amountMinor: bigint;
      idempotencyKey: string;
      reason: string;
    },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        JSON.stringify(["refund-request", businessId, input.idempotencyKey]),
      );
      const prior = await tx.refundRecord.findFirst({
        where: { businessId, idempotencyKey: input.idempotencyKey },
      });
      if (prior) {
        if (
          prior.originalEntryId !== input.originalEntryId ||
          BigInt(prior.amountMinor) !== input.amountMinor ||
          prior.reason !== input.reason
        )
          throw new ConflictException(
            "Refund key already used for another request",
          );
        return prior;
      }
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `refund:${businessId}:${input.originalEntryId}`,
      );
      const original = await tx.financialLedgerEntry.findFirst({
        where: { id: input.originalEntryId, businessId, type: "CHARGE" },
      });
      if (!original) throw new NotFoundException("Charge not found");
      const refunded = await tx.refundRecord.aggregate({
        where: { businessId, originalEntryId: original.id },
        _sum: { amountMinor: true },
      });
      if (
        input.amountMinor <= 0n ||
        BigInt(refunded._sum.amountMinor ?? 0) + input.amountMinor >
          BigInt(original.amountMinor)
      )
        throw new ConflictException("Refund exceeds refundable amount");
      const reversal = await tx.financialLedgerEntry.create({
        data: {
          businessId,
          type: "REFUND",
          amountMinor: input.amountMinor,
          currency: original.currency,
          sourceType: "REFUND",
          sourceId: original.id,
          idempotencyKey: `ledger:${input.idempotencyKey}`,
          reason: input.reason,
          actorId: user.id,
          reversalOfId: original.id,
        },
      });
      const record = await tx.refundRecord.create({
        data: {
          businessId,
          originalEntryId: original.id,
          ledgerEntryId: reversal.id,
          amountMinor: input.amountMinor,
          currency: original.currency,
          idempotencyKey: input.idempotencyKey,
          reason: input.reason,
          actorId: user.id,
        },
      });
      await this.audit.record({
        businessId,
        actorId: user.id,
        actorType: user.role,
        action: "financial.refund_created",
        resourceType: "RefundRecord",
        resourceId: record.id,
        result: "SUCCEEDED",
        metadata: { originalEntryId: original.id, reason: input.reason },
      });
      return record;
    });
  }
  async summary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const rows = await this.db.financialLedgerEntry.findMany({
      where: { businessId },
      select: { type: true, amountMinor: true, currency: true },
    });
    const currencies = new Set(
      rows.map((x: { currency: string }) => x.currency),
    );
    if (currencies.size > 1)
      return {
        status: "MULTI_CURRENCY_REQUIRES_FX",
        currencies: [...currencies],
      };
    const currency = [...currencies][0] ?? null;
    const amount = (types: string[]) =>
      rows
        .filter((x: { type: string }) => types.includes(x.type))
        .reduce(
          (sum: bigint, x: { amountMinor: bigint }) =>
            sum + BigInt(x.amountMinor),
          0n,
        );
    return {
      status: rows.length ? "AVAILABLE" : "INSUFFICIENT_DATA",
      currency,
      grossRevenueMinor: amount(["CHARGE"]).toString(),
      refundsMinor: amount(["REFUND"]).toString(),
      platformRevenueMinor: amount(["COMMISSION", "PLATFORM_FEE"]).toString(),
      netRevenueMinor: (
        amount(["CHARGE"]) - amount(["REFUND", "COMMISSION", "PLATFORM_FEE"])
      ).toString(),
    };
  }
  forecast(
    user: AuthenticatedUser,
    businessId: string,
    periods: Array<{
      amountMinor: bigint;
      currency: string;
      evidenceId: string;
    }>,
    horizonDays: number,
  ) {
    return this.permissions
      .assertBusinessAccess(user, businessId, "financial:read")
      .then(() =>
        this.engine.forecast(
          periods.map((x) => ({
            amount: this.globalization.money(x.amountMinor, x.currency),
            evidenceId: x.evidenceId,
          })),
          horizonDays,
        ),
      );
  }
  async cashShift(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const [business, current, lastClosed] = await this.db.$transaction(
      [
        this.db.business.findUnique({
          where: { id: businessId },
          select: { currency: true },
        }),
        this.db.cashShift.findFirst({
          where: { businessId, openBusinessId: businessId },
        }),
        this.db.cashShift.findFirst({
          where: { businessId, openBusinessId: null },
          orderBy: [{ closedAt: "desc" }, { id: "desc" }],
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!business) throw new NotFoundException("Business not found");
    return {
      businessId,
      currency: business.currency,
      current: current ? this.cashShiftReceipt(current) : null,
      lastClosed: lastClosed ? this.cashShiftReceipt(lastClosed) : null,
    };
  }

  async openCashShift(
    user: AuthenticatedUser,
    businessId: string,
    amountMinor: string,
    currency: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const amount = this.cashCount(amountMinor);
    const business = await this.db.business.findUnique({
      where: { id: businessId },
      select: { currency: true },
    });
    if (!business) throw new NotFoundException("Business not found");
    if (currency !== business.currency)
      throw new ConflictException("Business currency changed");
    this.globalization.money(amount, currency);
    try {
      const shift = await this.db.cashShift.create({
        data: {
          businessId,
          openBusinessId: businessId,
          openingMinor: amount,
          currency,
          openedById: user.id,
        },
      });
      return this.cashShiftReceipt(shift);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        throw new ConflictException("Cash shift is already open");
      throw error;
    }
  }

  async closeCashShift(
    user: AuthenticatedUser,
    businessId: string,
    shiftId: string,
    countedMinor: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const [shift] = await this.db.cashShift.updateManyAndReturn({
      where: { id: shiftId, businessId, openBusinessId: businessId },
      data: {
        openBusinessId: null,
        countedClosingMinor: this.cashCount(countedMinor),
        closedAt: new Date(),
        closedById: user.id,
      },
    });
    if (!shift) throw new ConflictException("Cash shift is not open");
    return this.cashShiftReceipt(shift);
  }

  private cashCount(value: string) {
    if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,17})$/.test(value))
      throw new BadRequestException("Invalid cash amount");
    return BigInt(value);
  }

  private cashShiftReceipt(shift: CashShift) {
    return {
      id: shift.id,
      businessId: shift.businessId,
      currency: shift.currency,
      openingMinor: shift.openingMinor.toString(),
      countedClosingMinor: shift.countedClosingMinor?.toString() ?? null,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
    };
  }

  async appointmentCollection(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const where = this.appointmentChargeScope(businessId, appointmentId);
    const [booking, entries, paid, total] = await this.db.$transaction(
      async (tx: PrismaService) => {
        const [booking, entries, paid] = await Promise.all([
          tx.appointment.findFirst({
            where: { id: appointmentId, businessId, status: "COMPLETED" },
            select: { price: true, currency: true },
          }),
          tx.financialLedgerEntry.findMany({
            where,
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 50,
          }),
          tx.financialLedgerEntry.groupBy({
            by: ["currency"],
            where,
            _sum: { amountMinor: true },
          }),
        ]);
        if (!booking)
          throw new NotFoundException("Completed appointment not found");
        const total = await this.appointmentCollectionTotal(
          tx,
          businessId,
          appointmentId,
          booking,
        );
        return [booking, entries, paid, total] as const;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const remaining = total - this.paidAppointmentMinor(paid, booking.currency);
    return {
      businessId,
      appointmentId,
      currency: booking.currency,
      remainingMinor: (remaining > 0n ? remaining : 0n).toString(),
      items: entries.map((entry: FinancialLedgerEntry) =>
        this.collectionReceipt(entry),
      ),
    };
  }

  async collectAppointment(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    method: AppointmentTender,
    amountMinor?: string,
    requestId?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (
      (amountMinor === undefined) !== (requestId === undefined) ||
      (amountMinor !== undefined && !/^[1-9]\d{0,17}$/.test(amountMinor)) ||
      (requestId !== undefined && !/^[A-Za-z0-9_-]{1,128}$/.test(requestId))
    )
      throw new BadRequestException(
        "Partial collection requires a valid amount and request ID",
      );
    const part = amountMinor === undefined ? undefined : BigInt(amountMinor);
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["appointment-collection", businessId, appointmentId]),
        );
        const key = requestId
          ? `appointment-installment:${appointmentId}:${requestId}`
          : `appointment-collection:${appointmentId}`;
        const scope = this.appointmentChargeScope(businessId, appointmentId);
        if (part !== undefined) {
          const existing = await tx.financialLedgerEntry.findFirst({
            where: { ...scope, idempotencyKey: key },
          });
          if (existing) {
            if (
              existing.tenderMethod !== method ||
              BigInt(existing.amountMinor) !== part
            )
              throw new ConflictException("Collection request ID already used");
            return this.collectionReceipt(existing);
          }
        } else {
          const recorded = await this.appointmentCharges(
            tx,
            businessId,
            appointmentId,
          );
          const [firstCharge] = recorded;
          if (firstCharge) {
            if (
              recorded.length === 1 &&
              firstCharge.idempotencyKey === key &&
              firstCharge.tenderMethod === method
            )
              return this.collectionReceipt(firstCharge);
            throw new ConflictException(
              "Appointment already has a recorded charge",
            );
          }
        }
        const booking = await tx.appointment.findFirst({
          where: { id: appointmentId, businessId, status: "COMPLETED" },
          select: { price: true, currency: true },
        });
        if (!booking)
          throw new NotFoundException("Completed appointment not found");
        const total = await this.appointmentCollectionTotal(
          tx,
          businessId,
          appointmentId,
          booking,
        );
        const amount = part ?? total;
        if (amount <= 0n)
          throw new ConflictException("Appointment price is not collectible");
        if (part !== undefined) {
          const paid = await tx.financialLedgerEntry.groupBy({
            by: ["currency"],
            where: scope,
            _sum: { amountMinor: true },
          });
          if (
            this.paidAppointmentMinor(paid, booking.currency) + amount >
            total
          )
            throw new ConflictException(
              "Collection exceeds remaining appointment balance",
            );
        }
        let cashShiftId: string | undefined;
        if (method === "CASH") {
          const shifts: Array<{ id: string }> = await tx.$queryRawUnsafe(
            'SELECT id FROM "CashShift" WHERE "businessId" = $1 AND "openBusinessId" = $1 AND currency = $2 FOR UPDATE',
            businessId,
            booking.currency,
          );
          cashShiftId = shifts[0]?.id;
          if (!cashShiftId)
            throw new ConflictException(
              "Open a cash shift in the appointment currency first",
            );
        }
        const entry = await tx.financialLedgerEntry.create({
          data: {
            businessId,
            type: "CHARGE",
            amountMinor: amount,
            currency: booking.currency,
            tenderMethod: method,
            cashShiftId,
            sourceType: "APPOINTMENT",
            sourceId: appointmentId,
            idempotencyKey: key,
            reason: "MANUAL_APPOINTMENT_COLLECTION",
            actorId: user.id,
          },
        });
        return this.collectionReceipt(entry);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private appointmentCharges(
    db: PrismaService,
    businessId: string,
    appointmentId: string,
  ): Promise<FinancialLedgerEntry[]> {
    return db.financialLedgerEntry.findMany({
      where: this.appointmentChargeScope(businessId, appointmentId),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 2,
    });
  }

  private appointmentChargeScope(businessId: string, appointmentId: string) {
    return {
      businessId,
      type: "CHARGE" as const,
      sourceType: { in: ["APPOINTMENT", "BOOKING"] },
      sourceId: appointmentId,
    };
  }

  private paidAppointmentMinor(
    groups: Array<{ currency: string; _sum: { amountMinor: bigint | null } }>,
    currency: string,
  ) {
    if (groups.some((group) => group.currency !== currency))
      throw new ConflictException(
        "Appointment collection currencies do not match",
      );
    return groups[0]?._sum.amountMinor ?? 0n;
  }

  private async appointmentCollectionTotal(
    tx: PrismaService,
    businessId: string,
    appointmentId: string,
    booking: { currency: string; price: Prisma.Decimal | string },
  ) {
    const ticket = await tx.appointmentTicket.findUnique({
      where: { businessId_appointmentId: { businessId, appointmentId } },
      include: { lines: true },
    });
    if (!ticket?.lines.some((line) => line.kind === "PRODUCT"))
      return this.appointmentAmount(tx, booking);
    if (ticket.currency !== booking.currency)
      throw new ConflictException("Ticket currency does not match appointment");
    return ticket.lines.reduce(
      (total, line) => total + line.unitAmountMinor * BigInt(line.quantity),
      0n,
    );
  }

  private async appointmentAmount(
    tx: PrismaService,
    booking: { currency: string; price: Prisma.Decimal | string },
  ) {
    const currency = await tx.currencyDefinition.findUnique({
      where: { code: booking.currency },
      select: { minorUnit: true },
    });
    const isoScale = Intl.supportedValuesOf("currency").includes(
      booking.currency,
    )
      ? new Intl.NumberFormat("tr-TR", {
          style: "currency",
          currency: booking.currency,
        }).resolvedOptions().maximumFractionDigits
      : undefined;
    const scale = currency?.minorUnit ?? isoScale;
    if (
      typeof scale !== "number" ||
      !Number.isInteger(scale) ||
      scale < 0 ||
      scale > 6 ||
      scale !== isoScale
    )
      throw new ConflictException("Appointment currency precision unavailable");
    const minor = new Prisma.Decimal(booking.price).mul(10 ** scale);
    if (!minor.isInteger() || minor.lt(0))
      throw new ConflictException("Appointment price is not collectible");
    return BigInt(minor.toFixed(0));
  }

  private collectionReceipt(entry: FinancialLedgerEntry) {
    return {
      id: entry.id,
      businessId: entry.businessId,
      appointmentId: entry.sourceId,
      amountMinor: entry.amountMinor.toString(),
      currency: entry.currency,
      method: entry.tenderMethod,
    };
  }

  async appointmentTicket(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const ticket = await this.db.appointmentTicket.findUnique({
      where: { businessId_appointmentId: { businessId, appointmentId } },
      include: { lines: { orderBy: { position: "asc" } } },
    });
    return { ticket: ticket ? this.ticketReceipt(ticket) : null };
  }

  async createAppointmentTicket(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    products?: TicketProductDto[],
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const items = [...(products ?? [])].sort((first, second) =>
      first.productId.localeCompare(second.productId, "en"),
    );
    if (items.length) {
      if (
        items.length > 20 ||
        items.some(
          ({ quantity }) =>
            !Number.isInteger(quantity) || quantity < 1 || quantity > 1000,
        )
      )
        throw new BadRequestException("Invalid retail sale quantity");
      if (!inventoryEnabled())
        throw new ServiceUnavailableException("INVENTORY_DISABLED");
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "inventory:manage",
      );
      if (new Set(items.map((item) => item.productId)).size !== items.length)
        throw new BadRequestException("Use each product only once");
    }
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["appointment-collection", businessId, appointmentId]),
        );
        const previous = await tx.appointmentTicket.findUnique({
          where: { businessId_appointmentId: { businessId, appointmentId } },
          include: { lines: { orderBy: { position: "asc" } } },
        });
        if (previous) {
          const recorded = previous.lines.filter(
            (line) => line.kind === "PRODUCT",
          );
          if (
            products &&
            (recorded.length !== items.length ||
              recorded.some(
                (line, index) =>
                  line.referenceId !== items[index]?.productId ||
                  line.quantity !== items[index]?.quantity,
              ))
          )
            throw new ConflictException(
              "Appointment ticket already issued with different products",
            );
          return { ticket: this.ticketReceipt(previous) };
        }
        const appointment = await tx.appointment.findFirst({
          where: { id: appointmentId, businessId, status: "COMPLETED" },
          select: {
            currency: true,
            price: true,
            serviceId: true,
            service: { select: { name: true } },
          },
        });
        if (!appointment)
          throw new NotFoundException("Completed appointment not found");
        const serviceLine = {
          position: 1,
          kind: "SERVICE",
          referenceId: appointment.serviceId,
          label: appointment.service.name,
          quantity: 1,
          unitAmountMinor: await this.appointmentAmount(tx, appointment),
        };
        const lines = [serviceLine];
        for (const item of items) {
          const product = await tx.catalogProduct.findFirst({
            where: {
              id: item.productId,
              businessId,
              isActive: true,
              unit: "UNIT",
            },
          });
          if (!product)
            throw new NotFoundException("Active retail product not found");
          if (product.currency !== appointment.currency)
            throw new ConflictException(
              "Product currency does not match appointment",
            );
          const unitAmountMinor = await this.appointmentAmount(tx, product);
          if (unitAmountMinor <= 0n)
            throw new ConflictException("Product has no collectible price");
          const quantity = new Prisma.Decimal(item.quantity);
          const after = product.stockQuantity.minus(quantity);
          if (after.lt(0)) throw new ConflictException("Insufficient stock");
          const changed = await tx.catalogProduct.updateMany({
            where: { id: product.id, businessId, revision: product.revision },
            data: { stockQuantity: after, revision: { increment: 1 } },
          });
          if (changed.count !== 1)
            throw new ConflictException(
              "Stock changed; reload before confirming",
            );
          const hash = (value: string) =>
            createHash("sha256").update(value).digest("hex");
          const operation = await tx.inventoryOperation.create({
            data: {
              businessId,
              actorId: user.id,
              type: "MOVEMENT",
              keyHash: hash(
                JSON.stringify([
                  "appointment-ticket-product",
                  appointmentId,
                  product.id,
                ]),
              ),
              requestHash: hash(JSON.stringify([product.id, item.quantity])),
              response: {
                kind: "APPOINTMENT_TICKET_PRODUCT",
                appointmentId,
                productId: product.id,
                quantity: item.quantity,
                quantityAfter: after.toString(),
              },
            },
          });
          await tx.inventoryMovement.create({
            data: {
              businessId,
              productId: product.id,
              operationId: operation.id,
              direction: "OUT",
              quantity,
              quantityAfter: after,
              reason: "APPOINTMENT_TICKET_PRODUCT",
            },
          });
          lines.push({
            position: lines.length + 1,
            kind: "PRODUCT",
            referenceId: product.id,
            label: product.name,
            quantity: item.quantity,
            unitAmountMinor,
          });
        }
        const ticket = await tx.appointmentTicket.create({
          data: {
            businessId,
            appointmentId,
            currency: appointment.currency,
            createdById: user.id,
            lines: { create: items.length ? lines : serviceLine },
          },
          include: { lines: { orderBy: { position: "asc" } } },
        });
        return { ticket: this.ticketReceipt(ticket) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private ticketReceipt(
    ticket: Prisma.AppointmentTicketGetPayload<{ include: { lines: true } }>,
  ) {
    return {
      id: ticket.id,
      businessId: ticket.businessId,
      appointmentId: ticket.appointmentId,
      currency: ticket.currency,
      createdAt: ticket.createdAt,
      lines: ticket.lines.map((line) => ({
        position: line.position,
        kind: line.kind,
        label: line.label,
        quantity: line.quantity,
        unitAmountMinor: line.unitAmountMinor.toString(),
      })),
    };
  }

  async settlements(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    return this.db.financialSettlement.findMany({
      where: { businessId },
      orderBy: { periodEnd: "desc" },
      take: 100,
    });
  }
  async credits(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    return this.db.financialCreditGrant.findMany({
      where: { businessId },
      include: { consumptions: true },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
  }
  async processPaymentWebhook(
    provider: PaymentProvider,
    rawBody: Buffer,
    signature: string,
  ) {
    const event = await provider.verifyAndParseWebhook(rawBody, signature);
    if (!event.eventId || !event.tenantReference || !event.resourceReference)
      throw new BadRequestException("Invalid payment webhook event");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `payment-webhook:${event.eventId}`,
      );
      const existing = await tx.paymentWebhookEvent.findFirst({
        where: { eventId: event.eventId },
      });
      if (existing) return existing;
      const business = await tx.business.findUnique({
        where: { id: event.tenantReference },
        select: { id: true },
      });
      if (!business) throw new NotFoundException("Webhook tenant not found");
      return tx.paymentWebhookEvent.create({
        data: {
          businessId: business.id,
          eventId: event.eventId,
          eventType: event.type,
          resourceReference: event.resourceReference,
          payloadHash: "verified-by-provider",
        },
      });
    });
  }
}
export interface PaymentProvider {
  createPayment(input: {
    amountMinor: bigint;
    currency: string;
    providerCustomerRef: string;
  }): Promise<{ providerPaymentRef: string; status: string }>;
  refundPayment(input: {
    providerPaymentRef: string;
    amountMinor: bigint;
    idempotencyKey: string;
  }): Promise<{ providerRefundRef: string }>;
  createCustomer(input: {
    externalReference: string;
  }): Promise<{ providerCustomerRef: string }>;
  createSubscription(input: {
    providerCustomerRef: string;
    priceReference: string;
  }): Promise<{ providerSubscriptionRef: string }>;
  cancelSubscription(providerSubscriptionRef: string): Promise<void>;
  retrievePayment(providerPaymentRef: string): Promise<{ status: string }>;
  verifyAndParseWebhook(
    rawBody: Buffer,
    signature: string,
  ): Promise<{
    eventId: string;
    type: string;
    tenantReference: string;
    resourceReference: string;
  }>;
}
