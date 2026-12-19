/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  Prisma,
  type CashShift,
  type CashDrawerMovement,
  type FinancialLedgerEntry,
  type TicketLineReturn,
} from "@prisma/client";
import { publicProductVariant } from "../inventory/public-product-variant.js";
import { salesTicket, bookingBasket } from "@beauty-platform/types";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";
import { orderedProducts } from "./product-order-value.js";
import { inventoryEnabled } from "../inventory/inventory-policy.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { GlobalizationEngine } from "../globalization/globalization-engine.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { requestContext } from "../infrastructure/request-context.js";
import { MonetizationEngine } from "./monetization-engine.service.js";
import { forecastCalendar } from "./forecast-calendar.js";
import { describeCreditGrant } from "./grant-credit-balance.js";
import type {
  TenderCorrectionDto,
  AppointmentTender,
  TicketProductDto,
  RetailTicketDto,
  TicketLineReturnDto,
  CashDrawerMovementDto,
  ExternalTenderComparisonDto,
} from "./monetization.dto.js";
import type { SubscriptionStatus } from "./monetization.types.js";
import { staffFinancialReport } from "./staff-financial-report.js";
import { staffPaymentIntegrity } from "./staff-payment-integrity.js";
import { reconcileExternalTender } from "./external-tender-reconciliation.js";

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
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          action: "financial.subscription_transition",
          resourceType: "MonetizationSubscription",
          resourceId: subscriptionId,
          result: "SUCCEEDED",
          metadata: { fromStatus: current.status, toStatus: next, reason },
        },
        tx,
      );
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
    if (!Number.isFinite(input.occurredAt.getTime()))
      throw new BadRequestException("Invalid usage timestamp");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `usage:${businessId}:${input.idempotencyKey}`,
      );
      const prior = await tx.monetizationUsageRecord.findFirst({
        where: { businessId, idempotencyKey: input.idempotencyKey },
      });
      if (prior) {
        if (
          prior.marketId !== input.marketId ||
          prior.metric !== input.metric ||
          BigInt(prior.quantity) !== input.quantity ||
          prior.source !== input.source ||
          prior.occurredAt.getTime() !== input.occurredAt.getTime()
        )
          throw new ConflictException("Usage idempotency payload mismatch");
        this.logger.log({
          event: "financial_idempotent_replay",
          businessId,
          operation: "usage",
          correlationId: requestContext.get()?.requestId,
        });
        return prior;
      }
      const profile = await tx.tenantGlobalizationProfile.findFirst({
        where: { businessId },
        select: { marketId: true },
      });
      if (!profile || profile.marketId !== input.marketId)
        throw new ConflictException(
          "Usage market does not match tenant market",
        );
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
      if (prior) {
        if (
          prior.type !== input.type ||
          BigInt(prior.amountMinor) !== input.amountMinor ||
          prior.currency !== input.currency ||
          prior.sourceType !== input.sourceType ||
          prior.sourceId !== input.sourceId ||
          prior.reason !== input.reason ||
          prior.actorId !== user.id ||
          (prior.revenueStream ?? null) !== (input.revenueStream ?? null) ||
          (prior.reversalOfId ?? null) !== (input.reversalOfId ?? null)
        )
          throw new ConflictException("Ledger idempotency payload mismatch");
        return prior;
      }
      if (
        input.type === "REFUND" ||
        input.type === "REVERSAL" ||
        input.reversalOfId != null
      )
        throw new ConflictException(
          "Refunds and reversals require a dedicated workflow",
        );
      const entry = await tx.financialLedgerEntry.create({
        data: {
          businessId,
          ...input,
          actorId: user.id,
          correlationId: requestContext.get()?.requestId,
        },
      });
      await this.audit.record(
        {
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
        },
        tx,
      );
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
          prior.reason !== input.reason ||
          prior.actorId !== user.id ||
          prior.ticketReturnId != null
        )
          throw new ConflictException("Refund idempotency payload mismatch");
        return prior;
      }
      const original = await tx.financialLedgerEntry.findFirst({
        where: { id: input.originalEntryId, businessId, type: "CHARGE" },
      });
      if (!original) throw new NotFoundException("Charge not found");
      if (original.sourceType === "RETAIL_TICKET")
        throw new ConflictException("Use a ticket line return for this sale");
      if (["APPOINTMENT", "BOOKING"].includes(original.sourceType)) {
        await this.lockCollection(tx, businessId, original.sourceId, false);
        const mixed = await tx.appointmentTicket.findFirst({
          where: {
            businessId,
            appointmentId: original.sourceId,
            lines: { some: { kind: "PRODUCT" } },
          },
          select: { id: true },
        });
        if (mixed)
          throw new ConflictException("Use a ticket line return for this sale");
      }
      await this.lockChargeRefund(tx, businessId, input.originalEntryId);
      await this.assertRefundAmount(tx, original, input.amountMinor);
      const effective =
        original.sourceType === "APPOINTMENT"
          ? await tx.effectiveLedgerEntry.findFirstOrThrow({
              where: { businessId, id: original.id },
            })
          : original;
      const record = await this.writeRefund(tx, user, effective, input);
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          action: "financial.refund_created",
          resourceType: "RefundRecord",
          resourceId: record.id,
          result: "SUCCEEDED",
          metadata: { originalEntryId: original.id, reason: input.reason },
        },
        tx,
      );
      return record;
    });
  }
  private lockChargeRefund(
    tx: PrismaService,
    businessId: string,
    entryId: string,
  ) {
    return tx.$queryRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      `refund:${businessId}:${entryId}`,
    );
  }

  private lockCollection(
    tx: PrismaService,
    businessId: string,
    id: string,
    retail: boolean,
  ) {
    return tx.$queryRawUnsafe(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      JSON.stringify([
        retail ? "retail-collection" : "appointment-collection",
        businessId,
        id,
      ]),
    );
  }

  private async assertRefundAmount(
    tx: PrismaService,
    original: FinancialLedgerEntry,
    amountMinor: bigint,
  ) {
    const refunded = await tx.refundRecord.aggregate({
      where: { businessId: original.businessId, originalEntryId: original.id },
      _sum: { amountMinor: true },
    });
    if (
      amountMinor <= 0n ||
      BigInt(refunded._sum.amountMinor ?? 0) + amountMinor >
        original.amountMinor
    )
      throw new ConflictException("Refund exceeds refundable amount");
  }

  private async writeRefund(
    tx: PrismaService,
    user: AuthenticatedUser,
    original: FinancialLedgerEntry,
    input: { amountMinor: bigint; idempotencyKey: string; reason: string },
    ticketReturnId?: string,
  ) {
    const businessId = original.businessId;
    const cashShiftId =
      original.tenderMethod === "CASH"
        ? await this.lockOpenCashShift(tx, businessId, original.currency)
        : undefined;
    if (cashShiftId) {
      const shift = await tx.cashShift.findUniqueOrThrow({
        where: { id: cashShiftId, businessId },
      });
      if (
        shift.currency !== original.currency ||
        input.amountMinor > (await this.expectedCash(tx, shift))
      )
        throw new ConflictException("Cash refund exceeds expected drawer cash");
    }
    const reversal = await tx.financialLedgerEntry.create({
      data: {
        businessId,
        type: "REFUND",
        amountMinor: input.amountMinor,
        currency: original.currency,
        tenderMethod: original.tenderMethod ?? undefined,
        cashShiftId,
        sourceType: "REFUND",
        sourceId: original.id,
        idempotencyKey: `ledger:${input.idempotencyKey}`,
        reason: input.reason,
        actorId: user.id,
        reversalOfId: original.id,
      },
    });
    return tx.refundRecord.create({
      data: {
        businessId,
        originalEntryId: original.id,
        ticketReturnId,
        ledgerEntryId: reversal.id,
        amountMinor: input.amountMinor,
        currency: original.currency,
        idempotencyKey: input.idempotencyKey,
        reason: input.reason,
        actorId: user.id,
      },
    });
  }

  async ticketRefundEvidence(
    user: AuthenticatedUser,
    businessId: string,
    ticketId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const ticket = await tx.appointmentTicket.findFirst({
          where: { id: ticketId, businessId },
          include: {
            lines: {
              orderBy: { position: "asc" },
              include: { returns: { select: { quantity: true } } },
            },
          },
        });
        if (!ticket) throw new NotFoundException("Ticket not found");
        const retail = ticket.appointmentId === null;
        const saleId = ticket.appointmentId ?? ticket.id;
        const scope = this.appointmentChargeScope(businessId, saleId, retail);
        const [{ currency, total }, charges, paid] = await Promise.all([
          this.collectionValue(tx, businessId, saleId, retail),
          tx.effectiveLedgerEntry.findMany({
            where: { ...scope, tenderMethod: { not: null } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 51,
            select: {
              id: true,
              currency: true,
              tenderMethod: true,
              amountMinor: true,
            },
          }) as Promise<
            Array<
              Pick<
                FinancialLedgerEntry,
                "id" | "currency" | "tenderMethod" | "amountMinor"
              >
            >
          >,
          tx.financialLedgerEntry.groupBy({
            by: ["currency"],
            where: scope,
            _sum: { amountMinor: true },
          }),
        ]);
        if (
          currency !== ticket.currency ||
          charges.some((row) => row.currency !== currency)
        )
          throw new ConflictException("Refund evidence currency mismatch");
        // Fail closed rather than imply that a truncated list is complete.
        if (charges.length > 50)
          throw new ConflictException(
            "Refund evidence exceeds supported review limit",
          );
        const refunds: Array<{
          originalEntryId: string;
          currency: string;
          _sum: { amountMinor: bigint | null };
        }> = charges.length
          ? await tx.refundRecord.groupBy({
              by: ["originalEntryId", "currency"],
              where: {
                businessId,
                originalEntryId: { in: charges.map((row) => row.id) },
              },
              _sum: { amountMinor: true },
            })
          : [];
        if (refunds.some((row) => row.currency !== currency))
          throw new ConflictException("Refund evidence currency mismatch");
        const remaining = total - this.paidAppointmentMinor(paid, currency);
        if (remaining < 0n)
          throw new ConflictException(
            "Ticket collection balance requires reconciliation",
          );
        return {
          businessId,
          ticketId,
          currency,
          unpaidMinor: remaining.toString(),
          ticket: this.ticketReceipt(ticket),
          charges: charges.map((row) => {
            const refunded =
              refunds.find((refund) => refund.originalEntryId === row.id)?._sum
                .amountMinor ?? 0n;
            if (
              row.amountMinor < 0n ||
              refunded < 0n ||
              refunded > row.amountMinor
            )
              throw new ConflictException(
                "Refund evidence requires reconciliation",
              );
            return {
              id: row.id,
              method: row.tenderMethod,
              collectedMinor: row.amountMinor.toString(),
              refundedMinor: refunded.toString(),
              refundableMinor: (row.amountMinor - refunded).toString(),
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async returnTicketLine(
    user: AuthenticatedUser,
    businessId: string,
    ticketId: string,
    position: number,
    input: TicketLineReturnDto,
    expected?: { currency: string; waivedMinor: string },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (input.restock) {
      if (!inventoryEnabled())
        throw new ServiceUnavailableException("INVENTORY_DISABLED");
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "inventory:manage",
      );
    }
    const reason = input.reason.trim();
    const allocations = [...input.allocations].sort((a, b) =>
      a.originalEntryId.localeCompare(b.originalEntryId, "en"),
    );
    if (
      !Number.isSafeInteger(position) ||
      position < 1 ||
      position > 24 ||
      !reason ||
      new Set(allocations.map((item) => item.originalEntryId)).size !==
        allocations.length
    )
      throw new BadRequestException("Invalid ticket return");
    const requestHash = createHash("sha256")
      .update(
        JSON.stringify([
          ticketId,
          position,
          input.quantity,
          input.restock,
          reason,
          allocations.map(({ originalEntryId, amountMinor }) => [
            originalEntryId,
            amountMinor,
          ]),
        ]),
      )
      .digest("hex");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["ticket-return", businessId, input.requestId]),
        );
        const where = {
          businessId_requestId: { businessId, requestId: input.requestId },
        };
        const previous = await tx.ticketLineReturn.findUnique({ where });
        if (previous) {
          if (
            previous.requestHash !== requestHash ||
            (expected &&
              (previous.actorId !== user.id ||
                previous.waivedMinor.toString() !== expected.waivedMinor))
          )
            throw new ConflictException("Return request ID already used");
          if (expected) {
            const originalTicket = await tx.appointmentTicket.findFirst({
              where: { id: ticketId, businessId, currency: expected.currency },
              select: { id: true },
            });
            if (!originalTicket)
              throw new ConflictException("Return currency changed");
          }
          return this.ticketReturnReceipt(previous);
        }
        const ticket = await tx.appointmentTicket.findFirst({
          where: { id: ticketId, businessId },
          include: { lines: { where: { position } } },
        });
        const line = ticket?.lines[0];
        if (!ticket || !line)
          throw new NotFoundException("Ticket line not found");
        const saleId = ticket.appointmentId ?? ticket.id;
        const retail = ticket.appointmentId === null;
        await this.lockCollection(tx, businessId, saleId, retail);
        const returned = await tx.ticketLineReturn.aggregate({
          where: { businessId, ticketId, position },
          _sum: { quantity: true },
        });
        if (
          input.quantity <= 0 ||
          (returned._sum.quantity ?? 0) + input.quantity > line.quantity
        )
          throw new ConflictException("Return exceeds sold quantity");
        const amountMinor = line.unitAmountMinor * BigInt(input.quantity);
        const refundMinor = allocations.reduce(
          (total, part) => total + BigInt(part.amountMinor),
          0n,
        );
        if (amountMinor <= 0n || refundMinor > amountMinor)
          throw new ConflictException(
            "Refund allocation exceeds the ticket line price",
          );
        const waivedMinor = amountMinor - refundMinor;
        if (
          expected &&
          (ticket.currency !== expected.currency ||
            waivedMinor.toString() !== expected.waivedMinor)
        )
          throw new ConflictException("Return quote changed");
        if (waivedMinor > 0n) {
          const { currency, total } = await this.collectionValue(
            tx,
            businessId,
            saleId,
            retail,
          );
          const paid = await tx.financialLedgerEntry.groupBy({
            by: ["currency"],
            where: this.appointmentChargeScope(businessId, saleId, retail),
            _sum: { amountMinor: true },
          });
          if (
            currency !== ticket.currency ||
            waivedMinor > total - this.paidAppointmentMinor(paid, currency)
          )
            throw new ConflictException(
              "Cancelled amount exceeds the unpaid balance",
            );
        }
        const paidEntries = [];
        for (const allocation of allocations) {
          await this.lockChargeRefund(
            tx,
            businessId,
            allocation.originalEntryId,
          );
          const original = await tx.effectiveLedgerEntry.findFirst({
            where: {
              ...this.appointmentChargeScope(businessId, saleId, retail),
              id: allocation.originalEntryId,
              currency: ticket.currency,
              tenderMethod: { not: null },
            },
          });
          if (!original?.tenderMethod)
            throw new NotFoundException(
              "Manual collection for this ticket not found",
            );
          const amount = BigInt(allocation.amountMinor);
          await this.assertRefundAmount(tx, original, amount);
          paidEntries.push({ original, amountMinor: amount });
        }
        const record = await tx.ticketLineReturn.create({
          data: {
            businessId,
            ticketId,
            position,
            quantity: input.quantity,
            restocked: input.restock,
            waivedMinor,
            reason,
            requestId: input.requestId,
            requestHash,
            actorId: user.id,
          },
        });
        for (const entry of paidEntries) {
          await this.writeRefund(
            tx,
            user,
            entry.original,
            {
              amountMinor: entry.amountMinor,
              idempotencyKey: `ticket-return:${record.id}:${entry.original.id}`,
              reason,
            },
            record.id,
          );
        }
        if (input.restock) {
          if (line.kind !== "PRODUCT")
            throw new ConflictException("Only products can be restocked");
          await this.restockTicketProduct(
            tx,
            user,
            businessId,
            line.referenceId,
            record,
          );
        }
        return this.ticketReturnReceipt(record);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async restockTicketProduct(
    tx: PrismaService,
    user: AuthenticatedUser,
    businessId: string,
    productId: string,
    record: TicketLineReturn,
  ) {
    const product = await tx.catalogProduct.findFirst({
      where: { id: productId, businessId, isActive: true, unit: "UNIT" },
    });
    if (!product)
      throw new ConflictException("Product is not eligible for restock");
    const quantity = new Prisma.Decimal(record.quantity);
    const after = product.stockQuantity.plus(quantity);
    if (after.gt("999999999999.999"))
      throw new ConflictException("Stock limit exceeded");
    const changed = await tx.catalogProduct.updateMany({
      where: { id: product.id, businessId, revision: product.revision },
      data: { stockQuantity: after, revision: { increment: 1 } },
    });
    if (changed.count !== 1)
      throw new ConflictException("Stock changed; retry the return");
    const keyHash = createHash("sha256")
      .update(JSON.stringify(["ticket-return", record.id]))
      .digest("hex");
    const operation = await tx.inventoryOperation.create({
      data: {
        businessId,
        actorId: user.id,
        type: "MOVEMENT",
        keyHash,
        requestHash: record.requestHash,
        response: {
          kind: "TICKET_RETURN",
          ticketId: record.ticketId,
          returnId: record.id,
          quantityAfter: after.toString(),
        },
      },
    });
    await tx.inventoryMovement.create({
      data: {
        businessId,
        productId,
        operationId: operation.id,
        direction: "IN",
        quantity,
        quantityAfter: after,
        reason: "TICKET_RETURN",
      },
    });
  }

  private ticketReturnReceipt(record: TicketLineReturn) {
    return {
      id: record.id,
      businessId: record.businessId,
      ticketId: record.ticketId,
      position: record.position,
      quantity: record.quantity,
      restocked: record.restocked,
      waivedMinor: (record.waivedMinor ?? 0n).toString(),
    };
  }

  async revenueSummary(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true, createdAt: true },
        });
        if (!tenant) throw new NotFoundException("Business not found");
        const end = DateTime.now().setZone(tenant.timezone).startOf("day");
        if (!end.isValid)
          throw new ConflictException("Business timezone invalid");
        const start = end.minus({ days: 30 });
        const rows: Array<{
          currency: string;
          grossRevenueMinor: string;
          refundsMinor: string;
          commissionMinor: string;
          platformFeeMinor: string;
          count: string;
        }> = await tx.$queryRawUnsafe(
          `SELECT currency,
             COALESCE(SUM("amountMinor"::numeric) FILTER (WHERE type='CHARGE'),0)::text AS "grossRevenueMinor",
             COALESCE(SUM("amountMinor"::numeric) FILTER (WHERE type='REFUND'),0)::text AS "refundsMinor",
             COALESCE(SUM("amountMinor"::numeric) FILTER (WHERE type='COMMISSION'),0)::text AS "commissionMinor",
             COALESCE(SUM("amountMinor"::numeric) FILTER (WHERE type='PLATFORM_FEE'),0)::text AS "platformFeeMinor",
             COUNT(*)::text AS count
           FROM "FinancialLedgerEntry"
           WHERE "businessId"=$1 AND "createdAt">=$2 AND "createdAt"<$3
             AND type IN ('CHARGE','REFUND','COMMISSION','PLATFORM_FEE')
           GROUP BY currency ORDER BY currency`,
          businessId,
          start.toJSDate(),
          end.toJSDate(),
        );
        return {
          businessId,
          days: 30,
          timezone: tenant.timezone,
          start: start.toISODate(),
          endExclusive: end.toISODate(),
          coverage: "RECORDED_LEDGER_ONLY",
          fullHistoryPossible: tenant.createdAt <= start.toJSDate(),
          status: rows.length ? "AVAILABLE" : "INSUFFICIENT_DATA",
          totals: rows.map((row) => {
            const values = [
              row.grossRevenueMinor,
              row.refundsMinor,
              row.commissionMinor,
              row.platformFeeMinor,
            ];
            if (values.some((value) => !/^\d+$/.test(value)))
              throw new ConflictException("Ledger amounts require review");
            return {
              ...row,
              netRevenueMinor: (
                BigInt(values[0]!) -
                BigInt(values[1]!) -
                BigInt(values[2]!) -
                BigInt(values[3]!)
              ).toString(),
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async externalTenderComparison(
    user: AuthenticatedUser,
    businessId: string,
    input: ExternalTenderComparisonDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(input.day) ||
      !/^[A-Z]{3}$/.test(input.currency) ||
      !["POS", "BANK_TRANSFER"].includes(input.method) ||
      !["COMPLETE", "PARTIAL", "UNKNOWN"].includes(input.coverage) ||
      !["GROSS_TRANSACTIONS", "NET_SETTLEMENT", "UNKNOWN"].includes(
        input.basis,
      ) ||
      !/^(?:0|[1-9]\d{0,17})$/.test(input.collectedMinor) ||
      !/^(?:0|[1-9]\d{0,17})$/.test(input.refundedMinor) ||
      !input.evidenceId.trim() ||
      input.evidenceId.length > 128
    )
      throw new BadRequestException("Invalid manual comparison");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        });
        if (!tenant) throw new NotFoundException("Business not found");
        const start = DateTime.fromISO(input.day, {
          zone: tenant.timezone,
        }).startOf("day");
        const end = start.plus({ days: 1 });
        if (
          !start.isValid ||
          start.toISODate() !== input.day ||
          end > DateTime.now()
        )
          throw new BadRequestException(
            "Only completed business-local days can be compared",
          );
        const rows: Array<{
          collected: string;
          refunded: string;
          unknownCount: string;
        }> = await tx.$queryRawUnsafe(
          `SELECT COALESCE(SUM("amountMinor"::numeric) FILTER (WHERE type='CHARGE' AND "tenderMethod"::text=$3),0)::text AS collected,
                COALESCE(SUM("amountMinor"::numeric) FILTER (WHERE type='REFUND' AND "tenderMethod"::text=$3),0)::text AS refunded,
                COUNT(*) FILTER (WHERE "tenderMethod" IS NULL)::text AS "unknownCount"
         FROM "EffectiveLedgerEntry" WHERE "businessId"=$1 AND currency=$2
           AND "createdAt">=$4 AND "createdAt"<$5 AND type IN ('CHARGE','REFUND')`,
          businessId,
          input.currency,
          input.method,
          start.toJSDate(),
          end.toJSDate(),
        );
        const row = rows[0];
        if (
          !row ||
          ![row.collected, row.refunded, row.unknownCount].every((v) =>
            /^\d+$/.test(v),
          )
        )
          throw new ConflictException("Ledger totals unavailable");
        const ledger = {
          businessId,
          currency: input.currency,
          method: input.method,
          start: start.toJSDate(),
          end: end.toJSDate(),
          collectedMinor: BigInt(row.collected),
          refundedMinor: BigInt(row.refunded),
        };
        const observation = {
          ...ledger,
          evidenceId: input.evidenceId.trim(),
          coverage: input.coverage,
          basis: input.basis,
          collectedMinor: BigInt(input.collectedMinor),
          refundedMinor: BigInt(input.refundedMinor),
        };
        const compared = reconcileExternalTender(ledger, observation);
        // Manual entry cannot prove provenance or coverage. Never expose TOTALS_MATCH as verified.
        const status =
          compared.status === "INSUFFICIENT_EVIDENCE"
            ? "INSUFFICIENT_EVIDENCE"
            : compared.status === "TOTALS_MATCH" && row.unknownCount === "0"
              ? "MANUAL_TOTALS_EQUAL"
              : "REVIEW_REQUIRED";
        return {
          businessId,
          currency: input.currency,
          method: input.method,
          day: input.day,
          timezone: tenant.timezone,
          evidence: "OPERATOR_ENTERED_UNVERIFIED",
          status,
          unknownTenderCount: row.unknownCount,
          ledgerCollectedMinor: row.collected,
          ledgerRefundedMinor: row.refunded,
          observedCollectedMinor: input.collectedMinor,
          observedRefundedMinor: input.refundedMinor,
          collectionVarianceMinor:
            "collectionVarianceMinor" in compared
              ? (compared.collectionVarianceMinor?.toString() ?? null)
              : null,
          refundVarianceMinor:
            "refundVarianceMinor" in compared
              ? (compared.refundVarianceMinor?.toString() ?? null)
              : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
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
  async ledgerForecast(
    user: AuthenticatedUser,
    businessId: string,
    horizonDays: number,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (!Number.isInteger(horizonDays) || horizonDays < 1 || horizonDays > 365)
      throw new BadRequestException("Forecast horizon must be 1 to 365 days");

    type Row = {
      currency: string;
      type: string;
      _sum: { amountMinor: bigint | null };
    };
    const {
      calendar,
      periods,
      expenses,
      fullHistoryPossible,
    }: {
      calendar: ReturnType<typeof forecastCalendar>;
      periods: Row[][];
      expenses: {
        currency: string;
        olderMinor: string | null;
        recentMinor: string | null;
      }[];
      fullHistoryPossible: boolean;
    } = await this.db.$transaction(
      async (tx: PrismaService) => {
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true, createdAt: true },
        });
        if (!business) throw new NotFoundException("Business not found");
        const calendar = forecastCalendar(business.timezone, new Date());
        const fullHistoryPossible = business.createdAt <= calendar.start;
        const windows = [
          { gte: calendar.start, lt: calendar.middle },
          { gte: calendar.middle, lt: calendar.end },
        ];
        if (!fullHistoryPossible)
          return { calendar, periods: [], expenses: [], fullHistoryPossible };
        const localDay = (date: Date) =>
          DateTime.fromJSDate(date, { zone: calendar.timezone }).toISODate();
        const [periods, expenses] = await Promise.all([
          Promise.all(
            windows.map((createdAt) =>
              tx.financialLedgerEntry.groupBy({
                by: ["currency", "type"],
                where: {
                  businessId,
                  createdAt,
                  type: {
                    in: ["CHARGE", "REFUND", "COMMISSION", "PLATFORM_FEE"],
                  },
                },
                _sum: { amountMinor: true },
              }),
            ),
          ),
          tx.$queryRawUnsafe(
            `WITH entries AS (
                SELECT currency, day, CASE WHEN "reversalOfId" IS NULL
                  THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END AS amount
                FROM "OperatingExpense"
                WHERE "businessId" = $1 AND day >= $2 AND day < $4
              )
              SELECT currency,
                (SUM(amount) FILTER (WHERE day < $3))::text AS "olderMinor",
                (SUM(amount) FILTER (WHERE day >= $3))::text AS "recentMinor"
              FROM entries GROUP BY currency`,
            businessId,
            localDay(calendar.start),
            localDay(calendar.middle),
            localDay(calendar.end),
          ),
        ]);
        return { calendar, periods, expenses, fullHistoryPossible };
      },
      { isolationLevel: "RepeatableRead" },
    );
    const currencies = [
      ...new Set(periods.flatMap((rows) => rows.map((row) => row.currency))),
    ].sort();
    const forecasts = currencies.map((currency) => {
      const rows = periods.map((period) =>
        period.filter((row) => row.currency === currency),
      );
      const observed = rows.filter((period) =>
        period.some((row) => row.type === "CHARGE"),
      ).length;
      const base = {
        currency,
        observedWindows: observed,
      };
      if (observed !== 2)
        return { ...base, status: "INSUFFICIENT_DATA" as const };
      const amount = (types: string[]) =>
        rows
          .flat()
          .reduce(
            (sum, row) =>
              types.includes(row.type)
                ? sum + BigInt(row._sum.amountMinor ?? 0)
                : sum,
            0n,
          );
      const gross = amount(["CHARGE"]);
      const refunds = amount(["REFUND"]);
      const fees = amount(["COMMISSION", "PLATFORM_FEE"]);
      const project = (value: bigint) =>
        ((value * BigInt(horizonDays)) / 60n).toString();
      const net = project(gross - refunds - fees);
      const expense = expenses.find((row) => row.currency === currency);
      let operatingExpenseProjection = null;
      if (
        expense &&
        expense.olderMinor !== null &&
        expense.recentMinor !== null
      ) {
        const expenseMinor = project(
          BigInt(expense.olderMinor) + BigInt(expense.recentMinor),
        );
        operatingExpenseProjection = {
          expenseMinor,
          netAfterExpenseMinor: (BigInt(net) - BigInt(expenseMinor)).toString(),
        };
      }
      return {
        ...base,
        status: "AVAILABLE" as const,
        grossRevenueMinor: project(gross),
        refundsMinor: project(refunds),
        feesMinor: project(fees),
        netRevenueMinor: net,
        operatingExpenseProjection,
      };
    });
    return {
      businessId,
      horizonDays,
      method: "HISTORICAL_DAILY_AVERAGE_LOCAL",
      timezone: calendar.timezone,
      historyStart: calendar.start.toISOString(),
      historyEndExclusive: calendar.end.toISOString(),
      historyDays: calendar.historyDays,
      fullHistoryPossible,
      coverage: "NOT_VERIFIED" as const,
      status: forecasts.some((forecast) => forecast.status === "AVAILABLE")
        ? "AVAILABLE"
        : "INSUFFICIENT_DATA",
      forecasts,
    };
  }
  async refundReconciliation(
    user: AuthenticatedUser,
    businessId: string,
    days: number,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (!Number.isInteger(days) || days < 1 || days > 90)
      throw new BadRequestException(
        "Reconciliation range must be 1 to 90 days",
      );
    const end = new Date();
    const start = new Date(end.getTime() - days * 86_400_000);
    // A single statement provides a consistent read without exposing other tenants.
    const rows: Array<{
      receiptCount: string;
      mismatchedReceipts: string;
      unlinkedRefundEntries: string;
      overRefundedCharges: string;
    }> = await this.db.$queryRawUnsafe(
      `WITH receipts AS (
        SELECT * FROM "RefundRecord"
        WHERE "businessId" = $1
          AND "createdAt" >= $2 AND "createdAt" < $3
      ), relevant_charges AS (
        SELECT DISTINCT "originalEntryId" FROM receipts
      ), totals AS (
        SELECT r."originalEntryId", SUM(r."amountMinor") AS amount
        FROM "RefundRecord" r
        JOIN relevant_charges c
          ON c."originalEntryId" = r."originalEntryId"
        WHERE r."businessId" = $1 AND r."createdAt" < $3
        GROUP BY r."originalEntryId"
      )
      SELECT
        (SELECT COUNT(*)::text FROM receipts) AS "receiptCount",
        (SELECT COUNT(*)::text FROM receipts r
          LEFT JOIN "FinancialLedgerEntry" original
            ON original.id = r."originalEntryId"
            AND original."businessId" = r."businessId"
          LEFT JOIN "FinancialLedgerEntry" reversal
            ON reversal.id = r."ledgerEntryId"
            AND reversal."businessId" = r."businessId"
          WHERE original.id IS NULL OR reversal.id IS NULL
            OR original.type <> 'CHARGE' OR reversal.type <> 'REFUND'
            OR original.currency IS DISTINCT FROM r.currency
            OR reversal.currency IS DISTINCT FROM r.currency
            OR reversal."reversalOfId" IS DISTINCT FROM r."originalEntryId"
            OR reversal."amountMinor" IS DISTINCT FROM r."amountMinor"
            OR r."amountMinor" <= 0
        ) AS "mismatchedReceipts",
        (SELECT COUNT(*)::text FROM "FinancialLedgerEntry" e
          WHERE e."businessId" = $1 AND e.type = 'REFUND'
            AND e."createdAt" >= $2 AND e."createdAt" < $3
            AND NOT EXISTS (
              SELECT 1 FROM "RefundRecord" r
              WHERE r."businessId" = e."businessId"
                AND r."ledgerEntryId" = e.id
            )
        ) AS "unlinkedRefundEntries",
        (SELECT COUNT(*)::text FROM totals t
          JOIN "FinancialLedgerEntry" e ON e.id = t."originalEntryId"
            AND e."businessId" = $1 AND e.type = 'CHARGE'
          WHERE t.amount > e."amountMinor"
        ) AS "overRefundedCharges"`,
      businessId,
      start,
      end,
    );
    const result = rows[0];
    if (!result)
      throw new ConflictException("Reconciliation result unavailable");
    const issues =
      BigInt(result.mismatchedReceipts) +
      BigInt(result.unlinkedRefundEntries) +
      BigInt(result.overRefundedCharges);
    return {
      businessId,
      start: start.toISOString(),
      endExclusive: end.toISOString(),
      scope: "REFUND_RECEIPT_LEDGER",
      status:
        issues > 0n
          ? "REVIEW_REQUIRED"
          : BigInt(result.receiptCount) > 0n
            ? "NO_DISCREPANCIES"
            : "INSUFFICIENT_DATA",
      ...result,
    };
  }
  async cashShift(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const [business, current, lastClosed] = await Promise.all([
          tx.business.findUnique({
            where: { id: businessId },
            select: { currency: true },
          }),
          tx.cashShift.findFirst({
            where: { businessId, openBusinessId: businessId },
          }),
          tx.cashShift.findFirst({
            where: { businessId, openBusinessId: null },
            orderBy: [{ closedAt: "desc" }, { id: "desc" }],
          }),
        ]);
        if (!business) throw new NotFoundException("Business not found");
        const selected = current ?? lastClosed;
        const movements = selected
          ? await tx.cashDrawerMovement.findMany({
              where: { businessId, shiftId: selected.id },
              orderBy: [{ createdAt: "desc" }, { id: "desc" }],
              take: 20,
            })
          : [];
        return {
          businessId,
          currency: business.currency,
          movements: movements.map((row) => this.cashMovementReceipt(row)),
          current: current
            ? {
                ...this.cashShiftReceipt(current),
                expectedClosingMinor: (
                  await this.expectedCash(tx, current)
                ).toString(),
              }
            : null,
          lastClosed: lastClosed ? this.cashShiftReceipt(lastClosed) : null,
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async openCashShift(
    user: AuthenticatedUser,
    businessId: string,
    amountMinor: string,
    currency: string,
    requestId?: string,
    review?: { operationId: string; lastClosedId: string | null },
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const amount = this.cashCount(amountMinor);
    if (
      requestId !== undefined &&
      (typeof requestId !== "string" ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(requestId))
    )
      throw new BadRequestException("Invalid cash opening request");
    const create = async (tx: PrismaService) => {
      if (review && !requestId)
        throw new BadRequestException("Missing opening request");
      if (requestId !== undefined) {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["cash-open", businessId, requestId]),
        );
        const prior = await tx.cashShift.findUnique({
          where: {
            businessId_openingRequestId: {
              businessId,
              openingRequestId: requestId,
            },
          },
        });
        if (prior) {
          if (
            prior.openedById !== user.id ||
            prior.currency !== currency ||
            prior.openingMinor !== amount
          )
            throw new ConflictException("Cash opening request already used");
          // Return the original shift even if it is now closed. Never reopen it.
          return this.cashShiftReceipt(prior);
        }
      }
      if (review && requestId) {
        // A competing cancellation must not open the till.
        const claim = await tx.cashRecoveryOperation.updateMany({
          where: {
            id: review.operationId,
            businessId,
            actorId: user.id,
            domain: "CASH",
            requestId,
            status: "PREPARED",
          },
          data: { status: "DISPATCHED" },
        });
        if (claim.count !== 1)
          throw new ConflictException("Cash opening changed");
      }
      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { currency: true },
      });
      if (!business) throw new NotFoundException("Business not found");
      if (currency !== business.currency)
        throw new ConflictException("Business currency changed");
      this.globalization.money(amount, currency);
      const shift = await tx.cashShift.create({
        data: {
          businessId,
          openBusinessId: businessId,
          openingMinor: amount,
          currency,
          openedById: user.id,
          ...(requestId !== undefined ? { openingRequestId: requestId } : {}),
        },
      });
      if (review) {
        // The unique openBusinessId now excludes a concurrent new opening.
        // Check after insert so any previous open/close winner is visible
        // under READ COMMITTED. Throwing rolls back the shift and claim.
        const last = await tx.cashShift.findFirst({
          where: { businessId, openBusinessId: null },
          orderBy: [{ closedAt: "desc" }, { id: "desc" }],
          select: { id: true },
        });
        if ((last?.id ?? null) !== review.lastClosedId)
          throw new ConflictException("Previous cash closing changed");
        await tx.cashRecoveryOperation.update({
          where: { id: review.operationId },
          data: { status: "COMPLETED" },
        });
      }
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          action: "financial.cash_shift_opened",
          resourceType: "CashShift",
          resourceId: shift.id,
          result: "SUCCEEDED",
          metadata: { currency, openingMinor: amount.toString() },
        },
        tx,
      );
      return this.cashShiftReceipt(shift);
    };
    try {
      return await this.db.$transaction(create, {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      });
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
    varianceReason?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const counted = this.cashCount(countedMinor);
    const reason = varianceReason?.trim();
    if (reason && reason.length > 500)
      throw new BadRequestException("Cash difference reason is too long");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const shift = await this.lockSelectedCashShift(
          tx,
          businessId,
          shiftId,
          true,
        );
        if (shift.closedAt) {
          if (
            shift.closedById === user.id &&
            shift.countedClosingMinor === counted &&
            shift.closingVarianceMinor != null &&
            (shift.closingVarianceReason ?? null) ===
              (shift.closingVarianceMinor === 0n ? null : reason || null)
          )
            return this.cashShiftReceipt(shift);
          throw new ConflictException(
            "Cash shift is already closed with a different count or actor",
          );
        }
        const expected = await this.expectedCash(tx, shift);
        const variance = counted - expected;
        if (variance !== 0n && !reason)
          throw new BadRequestException(
            "A reason is required for a cash difference",
          );
        const finalized = await tx.cashShift.update({
          where: { id: shift.id, businessId },
          data: {
            openBusinessId: null,
            countedClosingMinor: counted,
            closedAt: new Date(),
            closedById: user.id,
            expectedClosingMinor: expected,
            closingVarianceMinor: variance,
            closingVarianceReason: variance === 0n ? null : reason,
          },
        });
        await this.audit.record(
          {
            businessId,
            actorId: user.id,
            actorType: user.role,
            action: "financial.cash_shift_closed",
            resourceType: "CashShift",
            resourceId: finalized.id,
            result: "SUCCEEDED",
            metadata: {
              currency: shift.currency,
              expectedClosingMinor: expected.toString(),
              countedClosingMinor: counted.toString(),
              closingVarianceMinor: variance.toString(),
            },
          },
          tx,
        );
        return this.cashShiftReceipt(finalized);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async cashShiftMovements(
    user: AuthenticatedUser,
    businessId: string,
    shiftId: string,
    after?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
    )
      throw new BadRequestException("Invalid cash movement cursor");
    const where = { businessId, shiftId };
    const shift = await this.db.cashShift.findFirst({
      where: { id: shiftId, businessId },
      select: { currency: true },
    });
    if (!shift) throw new NotFoundException("Cash shift not found");
    const anchor = after
      ? await this.db.cashDrawerMovement.findFirst({
          where: { ...where, id: after },
          select: { id: true, createdAt: true },
        })
      : null;
    if (after && !anchor)
      throw new BadRequestException("Invalid cash movement cursor");
    const rows = await this.db.cashDrawerMovement.findMany({
      where: {
        ...where,
        ...(anchor
          ? {
              OR: [
                { createdAt: { lt: anchor.createdAt } },
                { createdAt: anchor.createdAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 21,
    });
    return {
      businessId,
      shiftId,
      currency: shift.currency,
      items: rows.slice(0, 20).map((row) => this.cashMovementReceipt(row)),
      nextCursor: rows.length > 20 ? (rows[19]?.id ?? null) : null,
    };
  }

  async moveCashDrawer(
    user: AuthenticatedUser,
    businessId: string,
    shiftId: string,
    input: CashDrawerMovementDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const amount = this.cashCount(input.amountMinor);
    const reason = input.reason.trim();
    if (!reason || reason.length > 500 || amount <= 0n)
      throw new BadRequestException(
        "A positive cash amount and reason are required",
      );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["cash-drawer", businessId, input.requestId]),
        );
        const previous = await tx.cashDrawerMovement.findUnique({
          where: {
            businessId_requestId: { businessId, requestId: input.requestId },
          },
        });
        if (previous) {
          if (
            previous.shiftId !== shiftId ||
            previous.actorId !== user.id ||
            previous.amountMinor !== amount ||
            previous.reason !== reason ||
            previous.direction !== input.direction
          )
            throw new ConflictException(
              "Cash movement request ID already used",
            );
          return this.cashMovementReceipt(previous);
        }
        const shift = await this.lockSelectedCashShift(tx, businessId, shiftId);
        if (
          input.direction === "OUT" &&
          amount > (await this.expectedCash(tx, shift))
        )
          throw new ConflictException(
            "Cash payout exceeds expected drawer cash",
          );
        const movement = await tx.cashDrawerMovement.create({
          data: {
            businessId,
            shiftId,
            currency: shift.currency,
            actorId: user.id,
            amountMinor: amount,
            direction: input.direction,
            reason,
            requestId: input.requestId,
          },
        });
        await this.audit.record(
          {
            businessId,
            actorId: user.id,
            actorType: user.role,
            action: "financial.cash_drawer_movement_created",
            resourceType: "CashDrawerMovement",
            resourceId: movement.id,
            result: "SUCCEEDED",
            metadata: {
              shiftId,
              currency: shift.currency,
              direction: input.direction,
              amountMinor: amount.toString(),
            },
          },
          tx,
        );
        return this.cashMovementReceipt(movement);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async recordStaffCashPayment(
    tx: PrismaService,
    businessId: string,
    currency: string,
    amountMinor: bigint,
    actorId: string,
    earningId: string,
  ) {
    const shiftId = await this.lockOpenCashShift(tx, businessId, currency);
    const shift = await tx.cashShift.findUniqueOrThrow({
      where: { id: shiftId, businessId },
    });
    if (amountMinor <= 0n || amountMinor > (await this.expectedCash(tx, shift)))
      throw new ConflictException("Staff payment exceeds expected drawer cash");
    return tx.cashDrawerMovement.create({
      data: {
        businessId,
        currency,
        shiftId,
        amountMinor,
        actorId,
        direction: "OUT",
        reason: `Personel ödemesi · ${earningId}`,
        requestId: `staff-payment:${earningId}`,
      },
    });
  }

  private cashMovementReceipt(row: CashDrawerMovement) {
    return {
      id: row.id,
      businessId: row.businessId,
      shiftId: row.shiftId,
      currency: row.currency,
      direction: row.direction,
      amountMinor: row.amountMinor.toString(),
      reason: row.reason,
      actorId: row.actorId,
      createdAt: row.createdAt,
    };
  }

  private async lockSelectedCashShift(
    tx: PrismaService,
    businessId: string,
    shiftId: string,
    includeClosed = false,
  ) {
    const found: Array<{ id: string }> = await tx.$queryRawUnsafe(
      includeClosed
        ? 'SELECT id FROM "CashShift" WHERE id = $1 AND "businessId" = $2 FOR UPDATE'
        : 'SELECT id FROM "CashShift" WHERE id = $1 AND "businessId" = $2 AND "openBusinessId" = $2 FOR UPDATE',
      shiftId,
      businessId,
    );
    if (!found[0]) throw new ConflictException("Cash shift is not open");
    return tx.cashShift.findUniqueOrThrow({
      where: { id: shiftId, businessId },
    });
  }

  private async expectedCash(tx: PrismaService, shift: CashShift) {
    const scope = { businessId: shift.businessId, currency: shift.currency };
    const [totals, movements] = await Promise.all([
      tx.effectiveLedgerEntry.groupBy({
        by: ["type"],
        where: {
          ...scope,
          cashShiftId: shift.id,
          tenderMethod: "CASH",
          type: { in: ["CHARGE", "REFUND"] },
        },
        _sum: { amountMinor: true },
      }),
      tx.cashDrawerMovement.groupBy({
        by: ["direction"],
        where: { ...scope, shiftId: shift.id },
        _sum: { amountMinor: true },
      }),
    ]);
    const amount = (type: string) =>
      totals.find((row) => row.type === type)?._sum.amountMinor ?? 0n;
    const drawer = (direction: "IN" | "OUT") =>
      movements.find((row) => row.direction === direction)?._sum.amountMinor ??
      0n;
    return (
      shift.openingMinor +
      amount("CHARGE") -
      amount("REFUND") +
      drawer("IN") -
      drawer("OUT")
    );
  }

  async accountingExport(
    user: AuthenticatedUser,
    businessId: string,
    from: string,
    through: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (
      ![from, through].every(
        (day) => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day),
      )
    )
      throw new BadRequestException("Invalid accounting export dates");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true },
        });
        if (!tenant) throw new NotFoundException("Business not found");
        const start = DateTime.fromISO(from, { zone: tenant.timezone }).startOf(
          "day",
        );
        const last = DateTime.fromISO(through, {
          zone: tenant.timezone,
        }).startOf("day");
        const end = last.plus({ days: 1 });
        if (
          start.toISODate() !== from ||
          last.toISODate() !== through ||
          start > last ||
          end > start.plus({ days: 31 }) ||
          end > DateTime.now().setZone(tenant.timezone).startOf("day")
        )
          throw new BadRequestException(
            "Select up to 31 completed business days",
          );
        const period = { gte: start.toJSDate(), lt: end.toJSDate() };
        const maxRows = 2000;
        const [
          ledger,
          movements,
          closedShifts,
          expenses,
          staffAccruals,
          staffPayments,
        ] = await Promise.all([
          tx.effectiveLedgerEntry.findMany({
            where: { businessId, createdAt: period },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: maxRows + 1,
            select: {
              id: true,
              createdAt: true,
              type: true,
              amountMinor: true,
              currency: true,
              tenderMethod: true,
              cashShiftId: true,
              reversalOfId: true,
            },
          }),
          tx.cashDrawerMovement.findMany({
            where: { businessId, createdAt: period },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: maxRows + 1,
            select: {
              id: true,
              createdAt: true,
              direction: true,
              amountMinor: true,
              currency: true,
              shiftId: true,
            },
          }),
          tx.cashShift.findMany({
            where: { businessId, closedAt: period },
            orderBy: [{ closedAt: "asc" }, { id: "asc" }],
            take: maxRows + 1,
            select: {
              id: true,
              closedAt: true,
              currency: true,
              openingMinor: true,
              expectedClosingMinor: true,
              countedClosingMinor: true,
              closingVarianceMinor: true,
            },
          }),
          tx.operatingExpense.findMany({
            where: { businessId, day: { gte: from, lte: through } },
            orderBy: [{ day: "asc" }, { id: "asc" }],
            take: maxRows + 1,
            select: {
              id: true,
              day: true,
              createdAt: true,
              category: true,
              currency: true,
              amountMinor: true,
              reversalOfId: true,
            },
          }),
          tx.$queryRawUnsafe(
            `SELECT id, "createdAt", currency, "amountMinor"::text AS "amountMinor",
                    CASE WHEN "appointmentId" IS NULL THEN 'BONUS' ELSE 'COMMISSION' END AS type
               FROM "StaffEarning"
              WHERE "businessId" = $1 AND "createdAt" >= $2 AND "createdAt" < $3
              ORDER BY "createdAt", id LIMIT $4`,
            businessId,
            period.gte,
            period.lt,
            maxRows + 1,
          ),
          tx.$queryRawUnsafe(
            `SELECT p."earningId" AS id, p."createdAt", p.method, p."drawerId",
                    e.currency, e."amountMinor"::text AS "amountMinor"
               FROM "StaffEarningPayment" p
               JOIN "StaffEarning" e ON e."businessId" = p."businessId" AND e.id = p."earningId"
              WHERE p."businessId" = $1 AND p."createdAt" >= $2 AND p."createdAt" < $3
              ORDER BY p."createdAt", p."earningId" LIMIT $4`,
            businessId,
            period.gte,
            period.lt,
            maxRows + 1,
          ),
        ]);
        const rowCount =
          ledger.length +
          movements.length +
          closedShifts.length +
          expenses.length +
          staffAccruals.length +
          staffPayments.length;
        if (rowCount > maxRows)
          throw new BadRequestException(
            "Too many accounting rows; select a shorter period",
          );
        const exportLedger: Pick<FinancialLedgerEntry, "id" | "type">[] =
          ledger;
        const refundIds = exportLedger
          .filter((row) => row.type === "REFUND")
          .map((row) => row.id);
        const refunds: Array<{
          ledgerEntryId: string;
          originalEntryId: string;
        }> = refundIds.length
          ? await tx.refundRecord.findMany({
              where: {
                businessId,
                ledgerEntryId: { in: refundIds },
                originalEntry: { businessId },
              },
              select: { ledgerEntryId: true, originalEntryId: true },
            })
          : [];
        const originalByRefund = new Map(
          refunds.map((refund) => [
            refund.ledgerEntryId,
            refund.originalEntryId,
          ]),
        );
        await this.audit.record(
          {
            businessId,
            actorId: user.id,
            actorType: user.role,
            action: "financial.accounting_export",
            resourceType: "Business",
            resourceId: businessId,
            metadata: { from, through, rowCount },
            result: "SUCCEEDED",
          },
          tx,
        );
        return {
          version: "ORZELL_ACCOUNTING_V1",
          basis: "INTERNAL_RECORDS_ONLY",
          businessId,
          timezone: tenant.timezone,
          from,
          through,
          staffAccruals,
          staffPayments,
          ledger: ledger.map(
            (
              row: Prisma.FinancialLedgerEntryGetPayload<{
                select: {
                  id: true;
                  createdAt: true;
                  type: true;
                  amountMinor: true;
                  currency: true;
                  tenderMethod: true;
                  cashShiftId: true;
                  reversalOfId: true;
                };
              }>,
            ) => ({
              ...row,
              amountMinor: row.amountMinor.toString(),
              originalChargeId: originalByRefund.get(row.id) ?? null,
            }),
          ),
          movements: movements.map((row) => ({
            ...row,
            amountMinor: row.amountMinor.toString(),
          })),
          expenses: expenses.map((row) => ({
            ...row,
            amountMinor: row.amountMinor.toString(),
          })),
          closedShifts: closedShifts.map((row) => ({
            ...row,
            openingMinor: row.openingMinor.toString(),
            expectedClosingMinor: row.expectedClosingMinor?.toString() ?? null,
            countedClosingMinor: row.countedClosingMinor?.toString() ?? null,
            closingVarianceMinor: row.closingVarianceMinor?.toString() ?? null,
          })),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async dailyClose(user: AuthenticatedUser, businessId: string, day?: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (
      day !== undefined &&
      (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day))
    )
      throw new BadRequestException("Invalid closing day");
    return this.db.$transaction(
      async (tx: PrismaService) => {
        const tenant = await tx.business.findUnique({
          where: { id: businessId },
          select: { timezone: true, currency: true },
        });
        if (!tenant) throw new NotFoundException("Business not found");
        const now = DateTime.now().setZone(tenant.timezone);
        const local = day
          ? DateTime.fromISO(day, { zone: tenant.timezone })
          : now;
        if (!local.isValid || (day && local.toISODate() !== day))
          throw new BadRequestException(
            "Invalid closing day or business timezone",
          );
        const start = local.startOf("day");
        if (start > now.startOf("day"))
          throw new BadRequestException("Closing day is in the future");
        const businessDay = start.toISODate()!;
        const period = {
          gte: start.toJSDate(),
          lt: start.plus({ days: 1 }).toJSDate(),
        };
        const where = { businessId, createdAt: period };
        const [
          entries,
          drawer,
          discounts,
          tickets,
          shifts,
          personnel,
          expenses,
        ] = await Promise.all([
          tx.effectiveLedgerEntry.groupBy({
            by: ["currency", "type", "tenderMethod", "actorId"],
            where: {
              ...where,
              type: {
                in: ["CHARGE", "REFUND", "COMMISSION", "PLATFORM_FEE"],
              },
            },
            _sum: { amountMinor: true },
          }),
          tx.cashDrawerMovement.groupBy({
            by: ["currency", "direction", "actorId"],
            where,
            _sum: { amountMinor: true },
          }),
          tx.promotionRedemption.groupBy({
            by: ["currency"],
            where,
            _sum: { amountMinor: true },
          }) as Promise<
            Array<{ currency: string; _sum: { amountMinor: bigint | null } }>
          >,
          tx.appointmentTicket.groupBy({
            by: ["currency", "createdById"],
            where,
            _sum: { discountMinor: true },
            _count: { _all: true },
          }),
          tx.cashShift.findMany({
            where: {
              businessId,
              openedAt: { lt: period.lt },
              OR: [{ closedAt: null }, { closedAt: { gte: period.gte } }],
            },
            orderBy: [{ openedAt: "asc" }, { id: "asc" }],
          }),
          staffFinancialReport(tx, businessId, period.gte, period.lt, false),
          tx.$queryRaw<{ currency: string; amountMinor: string }[]>`
              SELECT currency, SUM(CASE WHEN "reversalOfId" IS NULL
                THEN "amountMinor"::numeric ELSE -"amountMinor"::numeric END)::text AS "amountMinor"
              FROM "OperatingExpense"
              WHERE "businessId" = ${businessId} AND day = ${businessDay}
              GROUP BY currency
            `,
        ]);
        const actorIds = new Set<string>();
        for (const row of entries) if (row.actorId) actorIds.add(row.actorId);
        for (const row of drawer) actorIds.add(row.actorId);
        for (const row of tickets) actorIds.add(row.createdById);
        for (const shift of shifts) {
          actorIds.add(shift.openedById);
          if (shift.closedById) actorIds.add(shift.closedById);
        }
        const staff: Array<{ userId: string | null; displayName: string }> =
          actorIds.size
            ? await tx.staff.findMany({
                where: { businessId, userId: { in: [...actorIds] } },
                orderBy: [{ isActive: "desc" }, { id: "asc" }],
                distinct: ["userId"],
                select: { userId: true, displayName: true },
              })
            : [];
        const staffNames = new Map(
          staff.map((row) => [row.userId, row.displayName]),
        );
        const currencies = new Set([
          tenant.currency as string,
          ...personnel.map((row) => row.currency),
          ...expenses.map((row) => row.currency),
          ...entries.map((row) => row.currency),
          ...drawer.map((row) => row.currency),
          ...discounts.map((row) => row.currency),
          ...tickets.map((row) => row.currency),
        ]);
        return {
          businessId,
          day: businessDay,
          timezone: tenant.timezone as string,
          // A current-day report is usable for the cash desk, not for completed-day
          // external statement comparison. Use the server's business-local date.
          completedThrough: now.minus({ days: 1 }).toISODate()!,
          shifts: shifts.map((shift) => {
            const receipt = this.cashShiftReceipt(shift);
            const closedInDay =
              shift.closedAt !== null && shift.closedAt < period.lt;
            return {
              ...receipt,
              carriedIn: shift.openedAt < period.gte,
              closedAt: closedInDay ? receipt.closedAt : null,
              closedById: closedInDay ? receipt.closedById : null,
              expectedClosingMinor: closedInDay
                ? receipt.expectedClosingMinor
                : null,
              countedClosingMinor: closedInDay
                ? receipt.countedClosingMinor
                : null,
              closingVarianceMinor: closedInDay
                ? receipt.closingVarianceMinor
                : null,
              closingVarianceReason: closedInDay
                ? receipt.closingVarianceReason
                : null,
              openedByName: staffNames.get(shift.openedById) ?? null,
              closedByName: closedInDay
                ? (staffNames.get(shift.closedById) ?? null)
                : null,
            };
          }),
          totals: [...currencies].sort().map((currency) => {
            const ledger = entries.filter((row) => row.currency === currency);
            const cash = drawer.filter((row) => row.currency === currency);
            const sales = tickets.filter((row) => row.currency === currency);
            const amount = (rows: typeof ledger, type: string) =>
              rows.reduce(
                (sum, row) =>
                  sum + (row.type === type ? (row._sum.amountMinor ?? 0n) : 0n),
                0n,
              );
            const cashAmount = (rows: typeof cash, direction: "IN" | "OUT") =>
              rows.reduce(
                (sum, row) =>
                  sum +
                  (row.direction === direction
                    ? (row._sum.amountMinor ?? 0n)
                    : 0n),
                0n,
              );
            const charges = amount(ledger, "CHARGE");
            const refunds = amount(ledger, "REFUND");
            const commission = amount(ledger, "COMMISSION");
            const fees = amount(ledger, "PLATFORM_FEE");
            const relevantActors = new Set([
              ...ledger.map((row) => row.actorId),
              ...cash.map((row) => row.actorId),
              ...sales.map((row) => row.createdById),
            ]);
            return {
              currency,
              collectedMinor: charges.toString(),
              refundedMinor: refunds.toString(),
              commissionMinor: commission.toString(),
              platformFeeMinor: fees.toString(),
              discountMinor: (
                (discounts.find((row) => row.currency === currency)?._sum
                  .amountMinor ?? 0n) +
                sales.reduce(
                  (sum, row) => sum + (row._sum?.discountMinor ?? 0n),
                  0n,
                )
              ).toString(),
              personnel:
                personnel.find((row) => row.currency === currency) ?? null,
              operatingExpenseMinor:
                expenses.find((row) => row.currency === currency)
                  ?.amountMinor ?? "0",
              netMinor: (charges - refunds - commission - fees).toString(),
              tenders: (["CASH", "POS", "BANK_TRANSFER", null] as const).map(
                (method) => {
                  const rows = ledger.filter(
                    (row) => row.tenderMethod === method,
                  );
                  return {
                    method,
                    collectedMinor: amount(rows, "CHARGE").toString(),
                    refundedMinor: amount(rows, "REFUND").toString(),
                  };
                },
              ),
              staff: [...relevantActors].map((actorId) => {
                const rows = ledger.filter((row) => row.actorId === actorId);
                const movements = cash.filter((row) => row.actorId === actorId);
                return {
                  actorId,
                  name: staffNames.get(actorId) ?? null,
                  ticketCount:
                    sales.find((row) => row.createdById === actorId)?._count
                      ._all ?? 0,
                  collectedMinor: amount(rows, "CHARGE").toString(),
                  refundedMinor: amount(rows, "REFUND").toString(),
                  cashInMinor: cashAmount(movements, "IN").toString(),
                  cashOutMinor: cashAmount(movements, "OUT").toString(),
                };
              }),
            };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async lockOpenCashShift(
    tx: PrismaService,
    businessId: string,
    currency: string,
  ) {
    const shifts: Array<{ id: string }> = await tx.$queryRawUnsafe(
      'SELECT id FROM "CashShift" WHERE "businessId" = $1 AND "openBusinessId" = $1 AND currency = $2 FOR UPDATE',
      businessId,
      currency,
    );
    const shift = shifts[0];
    if (!shift)
      throw new ConflictException(
        "Open a cash shift in the appointment currency first",
      );
    return shift.id;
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
      openingRequestId: shift.openingRequestId ?? null,
      countedClosingMinor: shift.countedClosingMinor?.toString() ?? null,
      expectedClosingMinor: shift.expectedClosingMinor?.toString() ?? null,
      closingVarianceMinor: shift.closingVarianceMinor?.toString() ?? null,
      closingVarianceReason: shift.closingVarianceReason ?? null,
      openedById: shift.openedById,
      closedById: shift.closedById,
      openedAt: shift.openedAt,
      closedAt: shift.closedAt,
    };
  }

  async tenderHistory(
    user: AuthenticatedUser,
    businessId: string,
    entryId: string,
    before?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (
      before !== undefined &&
      (!/^[1-9][0-9]{0,9}$/.test(before) || Number(before) > 2147483647)
    )
      throw new BadRequestException("Invalid revision");
    const rows = await this.db.tenderCorrection.findMany({
      where: {
        businessId,
        entryId,
        ...(before ? { revision: { lt: Number(before) } } : {}),
      },
      orderBy: { revision: "desc" },
      take: 21,
      select: {
        actorId: true,
        priorMethod: true,
        method: true,
        reason: true,
        revision: true,
        createdAt: true,
      },
    });
    return {
      businessId,
      entryId,
      items: rows.slice(0, 20),
      hasMore: rows.length > 20,
    };
  }
  async correctTender(
    user: AuthenticatedUser,
    businessId: string,
    entryId: string,
    input: TenderCorrectionDto,
  ) {
    const reason = input.reason.trim();
    if (reason.length < 3 || input.priorMethod === input.method)
      throw new BadRequestException(
        "A different method and a reason are required",
      );
    return this.db.$transaction(
      async (tx: PrismaService) => {
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "financial:manage",
          tx,
        );
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "member:manage",
          tx,
        );
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify(["external-tender-links", businessId]),
        );
        await this.lockCollection(tx, businessId, input.saleId, input.retail);
        await this.lockChargeRefund(tx, businessId, entryId);
        const row = await tx.effectiveLedgerEntry.findFirst({
          where: {
            businessId,
            id: entryId,
            type: "CHARGE",
            currency: "TRY",
            sourceId: input.saleId,
            sourceType: input.retail ? "RETAIL_TICKET" : "APPOINTMENT",
            reason: input.retail
              ? "MANUAL_RETAIL_COLLECTION"
              : "MANUAL_APPOINTMENT_COLLECTION",
          },
        });
        if (!row) throw new NotFoundException("Manual collection not found");
        if (row.amountMinor.toString() !== input.amountMinor)
          throw new ConflictException("Amount changed");
        const receipt = {
          businessId,
          entryId,
          requestId: input.requestId,
          priorMethod: input.priorMethod,
          method: input.method,
          revision: input.revision + 1,
          amountMinor: input.amountMinor,
          currency: "TRY",
        };
        const previous = await tx.tenderCorrection.findUnique({
          where: {
            businessId_requestId: { businessId, requestId: input.requestId },
          },
        });
        if (previous) {
          if (
            previous.entryId !== entryId ||
            previous.actorId !== user.id ||
            previous.revision !== receipt.revision ||
            previous.method !== input.method ||
            previous.priorMethod !== input.priorMethod ||
            previous.reason !== reason
          )
            throw new ConflictException("Correction request already used");
          return receipt;
        }
        if (
          row.tenderRevision !== input.revision ||
          row.tenderMethod !== input.priorMethod ||
          (await tx.refundRecord.findFirst({
            where: { businessId, originalEntryId: entryId },
          })) ||
          (await tx.externalTenderLink.findFirst({
            where: { businessId, ledgerEntryId: entryId, status: "ACTIVE" },
          }))
        )
          throw new ConflictException(
            "Check current tender, refunds and statement links",
          );
        let shiftId: string | null = null;
        if (input.method === "CASH" || input.priorMethod === "CASH") {
          shiftId = await this.lockOpenCashShift(tx, businessId, row.currency);
          const shift = await tx.cashShift.findUniqueOrThrow({
            where: { id: shiftId, businessId },
          });
          if (
            shift.openedAt > row.createdAt ||
            shift.closedAt ||
            (input.priorMethod === "CASH" &&
              (row.cashShiftId !== shiftId ||
                row.amountMinor > (await this.expectedCash(tx, shift))))
          )
            throw new ConflictException(
              "Original shift closed or insufficient drawer cash",
            );
        }
        await tx.tenderCorrection.create({
          data: {
            businessId,
            entryId,
            reason,
            shiftId,
            currency: row.currency,
            actorId: user.id,
            requestId: input.requestId,
            revision: receipt.revision,
            priorMethod: input.priorMethod,
            method: input.method,
          },
        });
        await tx.auditLog.create({
          data: {
            businessId,
            actorId: user.id,
            actorType: "USER",
            action: "financial.tender_corrected",
            resourceType: "FinancialLedgerEntry",
            resourceId: entryId,
            result: "SUCCEEDED",
            metadata: { ...receipt, shiftId },
          },
        });
        return receipt;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
  async appointmentCollection(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    retail = false,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const where = this.appointmentChargeScope(
      businessId,
      appointmentId,
      retail,
    );
    const [{ currency, total }, entries, paid] = await this.db.$transaction(
      async (tx: PrismaService) => {
        const [sale, entries, paid] = await Promise.all([
          this.collectionValue(tx, businessId, appointmentId, retail),
          tx.effectiveLedgerEntry.findMany({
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
        return [sale, entries, paid] as const;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    const remaining = total - this.paidAppointmentMinor(paid, currency);
    return {
      businessId,
      ...(retail ? { ticketId: appointmentId } : { appointmentId }),
      currency,
      remainingMinor: (remaining > 0n ? remaining : 0n).toString(),
      items: entries.map(
        (entry: FinancialLedgerEntry & { tenderRevision: number }) => ({
          ...this.collectionReceipt(entry),
          ...(entry.tenderRevision ? { revision: entry.tenderRevision } : {}),
        }),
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
    retail = false,
    expectedCurrency?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    if (
      (retail && !amountMinor) ||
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
        await this.lockCollection(tx, businessId, appointmentId, retail);
        const key = requestId
          ? `${retail ? "retail-installment" : "appointment-installment"}:${appointmentId}:${requestId}`
          : `appointment-collection:${appointmentId}`;
        const scope = this.appointmentChargeScope(
          businessId,
          appointmentId,
          retail,
        );
        if (part !== undefined) {
          const existing = await tx.financialLedgerEntry.findFirst({
            where: { ...scope, idempotencyKey: key },
          });
          if (existing) {
            if (
              existing.tenderMethod !== method ||
              BigInt(existing.amountMinor) !== part ||
              (expectedCurrency !== undefined &&
                (existing.currency !== expectedCurrency ||
                  existing.actorId !== user.id))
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
        const { currency, total } = await this.collectionValue(
          tx,
          businessId,
          appointmentId,
          retail,
        );
        if (expectedCurrency !== undefined && currency !== expectedCurrency)
          throw new ConflictException("Collection currency changed");
        const amount = part ?? total;
        if (amount <= 0n)
          throw new ConflictException("Appointment price is not collectible");
        if (part !== undefined) {
          const paid = await tx.financialLedgerEntry.groupBy({
            by: ["currency"],
            where: scope,
            _sum: { amountMinor: true },
          });
          if (this.paidAppointmentMinor(paid, currency) + amount > total)
            throw new ConflictException(
              "Collection exceeds remaining appointment balance",
            );
        }
        const cashShiftId =
          method === "CASH"
            ? await this.lockOpenCashShift(tx, businessId, currency)
            : undefined;
        const entry = await tx.financialLedgerEntry.create({
          data: {
            businessId,
            type: "CHARGE",
            amountMinor: amount,
            currency,
            tenderMethod: method,
            cashShiftId,
            sourceType: retail ? "RETAIL_TICKET" : "APPOINTMENT",
            sourceId: appointmentId,
            idempotencyKey: key,
            reason: retail
              ? "MANUAL_RETAIL_COLLECTION"
              : "MANUAL_APPOINTMENT_COLLECTION",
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

  private appointmentChargeScope(
    businessId: string,
    appointmentId: string,
    retail = false,
  ) {
    return {
      businessId,
      type: "CHARGE" as const,
      sourceType: {
        in: retail ? ["RETAIL_TICKET"] : ["APPOINTMENT", "BOOKING"],
      },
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

  private ticketTotal(
    lines: Array<{ unitAmountMinor: bigint; quantity: number }>,
  ) {
    return lines.reduce(
      (total, line) => total + line.unitAmountMinor * BigInt(line.quantity),
      0n,
    );
  }

  private waivedTicketMinor(returns?: Array<{ waivedMinor: bigint }>) {
    return (
      returns?.reduce((amount, item) => amount + item.waivedMinor, 0n) ?? 0n
    );
  }

  private async collectionValue(
    tx: PrismaService,
    businessId: string,
    id: string,
    retail: boolean,
  ) {
    if (retail) {
      const ticket = await tx.appointmentTicket.findFirst({
        where: { id, businessId, appointmentId: null },
        include: { lines: true, returns: { select: { waivedMinor: true } } },
      });
      if (!ticket) throw new NotFoundException("Retail ticket not found");
      return {
        currency: ticket.currency,
        total:
          this.ticketTotal(ticket.lines) -
          this.waivedTicketMinor(ticket.returns),
      };
    }
    const booking = await tx.appointment.findFirst({
      where: { id, businessId, status: "COMPLETED" },
      select: { price: true, currency: true },
    });
    if (!booking)
      throw new NotFoundException("Completed appointment not found");
    const ticket = await tx.appointmentTicket.findUnique({
      where: { businessId_appointmentId: { businessId, appointmentId: id } },
      include: { lines: true, returns: { select: { waivedMinor: true } } },
    });
    if (
      !ticket ||
      (!ticket.discountPercent &&
        !ticket.lines.some((line) => line.kind === "PRODUCT"))
    )
      return {
        currency: booking.currency,
        total:
          (await this.appointmentAmount(tx, booking)) -
          this.waivedTicketMinor(ticket?.returns),
      };
    if (ticket.currency !== booking.currency)
      throw new ConflictException("Ticket currency does not match appointment");
    return {
      currency: ticket.currency,
      total:
        this.ticketTotal(ticket.lines) - this.waivedTicketMinor(ticket.returns),
    };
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
      ...(entry.sourceType === "RETAIL_TICKET"
        ? { ticketId: entry.sourceId }
        : { appointmentId: entry.sourceId }),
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
      include: {
        lines: {
          orderBy: { position: "asc" },
          include: { returns: { select: { quantity: true } } },
        },
      },
    });
    return { ticket: ticket ? this.ticketReceipt(ticket) : null };
  }

  async createAppointmentTicket(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    products?: TicketProductDto[],
    expectedCurrency?: string,
    discountPercent?: number,
  ) {
    return this.createTicket(
      user,
      businessId,
      appointmentId,
      products,
      undefined,
      expectedCurrency,
      discountPercent,
    );
  }

  async retailTicket(
    user: AuthenticatedUser,
    businessId: string,
    ticketId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const ticket = await this.db.appointmentTicket.findFirst({
      where: { id: ticketId, businessId, appointmentId: null },
      include: {
        lines: {
          orderBy: { position: "asc" },
          include: { returns: { select: { quantity: true } } },
        },
      },
    });
    if (!ticket) throw new NotFoundException("Retail ticket not found");
    return { ticket: this.ticketReceipt(ticket) };
  }

  async retailTickets(
    user: AuthenticatedUser,
    businessId: string,
    after?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const scope = { businessId, appointmentId: null };
    if (after) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(after))
        throw new BadRequestException("Invalid retail history cursor");
      const anchor = await this.db.appointmentTicket.findFirst({
        where: { ...scope, id: after },
        select: { id: true },
      });
      if (!anchor)
        throw new NotFoundException("Retail history cursor not found");
    }
    const tickets = await this.db.appointmentTicket.findMany({
      where: scope,
      ...(after ? { cursor: { id: after }, skip: 1 } : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 31,
      include: {
        lines: {
          orderBy: { position: "asc" },
          include: { returns: { select: { quantity: true } } },
        },
      },
    });
    return {
      items: tickets.slice(0, 30).map((ticket) => this.ticketReceipt(ticket)),
      nextCursor: tickets.length > 30 ? tickets[29]!.id : null,
    };
  }

  async createRetailTicket(
    user: AuthenticatedUser,
    businessId: string,
    input: RetailTicketDto,
    expectedCurrency?: string,
  ) {
    if (input.requestId?.startsWith("pickup_"))
      throw new BadRequestException("Reserved order reference");
    if (!input.products?.length)
      throw new BadRequestException(
        "Retail sale requires at least one product",
      );
    return this.createTicket(
      user,
      businessId,
      undefined,
      input.products,
      input,
      expectedCurrency,
      input.discountPercent,
    );
  }

  async deliverProductOrder(
    user: AuthenticatedUser,
    businessId: string,
    orderId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:manage",
    );
    const order = await this.db.productOrder.findFirst({
      where: { id: orderId, businessId },
    });
    if (!order) throw new NotFoundException("Order not found");
    if (order.status === "CANCELLED")
      throw new ConflictException("Order cancelled");
    const products = orderedProducts(order.products);
    // Reserve this namespace so a direct retail sale cannot claim an order key.
    return this.createTicket(
      user,
      businessId,
      undefined,
      products,
      {
        requestId: "pickup_" + order.id,
        currency: order.currency,
        products,
      },
      undefined,
      undefined,
      order,
    );
  }

  async issueOperatorServiceTicket(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    expectedCurrency: string,
  ) {
    const { ticket } = await this.createTicket(
      user,
      businessId,
      appointmentId,
      undefined,
      undefined,
      expectedCurrency,
      undefined,
      undefined,
      true,
    );
    return { businessId, appointmentId, ticketId: ticket.id };
  }

  private async createTicket(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string | undefined,
    products?: TicketProductDto[],
    retail?: RetailTicketDto,
    expectedCurrency?: string,
    discountPercent?: number,
    order?: import("@prisma/client").ProductOrder,
    operator = false,
  ): Promise<{ ticket: ReturnType<MonetizationService["ticketReceipt"]> }> {
    if (operator) {
      if (
        !appointmentId ||
        !expectedCurrency ||
        products ||
        retail ||
        discountPercent !== undefined ||
        order
      )
        throw new BadRequestException(
          "Operator access is limited to service ticket entry",
        );
    } else {
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "financial:manage",
      );
    }
    if (retail?.businessCustomerId)
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "customer:read",
      );
    const items = [...(products ?? [])].sort((first, second) =>
      first.productId.localeCompare(second.productId, "en"),
    );
    if (items.length) {
      if (
        items.length > 20 ||
        items.some(
          ({ quantity, expectedRevision, expectedUnitAmountMinor }) =>
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 1000 ||
            (expectedRevision === undefined) !==
              (expectedUnitAmountMinor === undefined) ||
            (expectedRevision !== undefined &&
              (!Number.isInteger(expectedRevision) ||
                expectedRevision < 0 ||
                expectedRevision > 2147483647 ||
                typeof expectedUnitAmountMinor !== "string" ||
                !/^[1-9]\d{0,17}$/.test(expectedUnitAmountMinor))),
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
        if (operator) {
          // Serialize with revocation and authorize before returning any replay receipt.
          const grant = await tx.$queryRaw<{ userId: string }[]>`
            SELECT g."userId" FROM "TicketOperator" g
            JOIN "Business" b ON b.id = g."businessId"
            JOIN "User" u ON u.id = g."userId"
            WHERE g."businessId" = ${businessId} AND g."userId" = ${user.id}
              AND b.status = 'ACTIVE' AND u."accountDeletedAt" IS NULL
            FOR UPDATE OF g
          `;
          if (!grant.length)
            throw new ForbiddenException("Ticket entry access denied");
        }
        await tx.$queryRawUnsafe(
          "SELECT pg_advisory_xact_lock(hashtext($1))::text",
          JSON.stringify([
            retail ? "retail-ticket" : "appointment-collection",
            businessId,
            retail?.requestId ?? appointmentId,
          ]),
        );
        const previous = await tx.appointmentTicket.findUnique({
          where: retail
            ? {
                businessId_retailRequestId: {
                  businessId,
                  retailRequestId: retail.requestId,
                },
              }
            : {
                businessId_appointmentId: {
                  businessId,
                  appointmentId: appointmentId!,
                },
              },
          include: {
            lines: {
              orderBy: { position: "asc" },
              include: { returns: { select: { quantity: true } } },
            },
          },
        });
        if (previous) {
          if (
            order &&
            !(await tx.productOrder.findFirst({
              where: {
                id: order.id,
                businessId,
                ticketId: previous.id,
                status: "DELIVERED",
              },
            }))
          )
            throw new ConflictException("Unlinked order ticket");
          if ((previous.discountPercent ?? undefined) !== discountPercent)
            throw new ConflictException("Ticket discount changed");
          const recorded = previous.lines.filter(
            (line) => line.kind === "PRODUCT",
          );
          if (
            (expectedCurrency !== undefined &&
              (previous.currency !== expectedCurrency ||
                previous.createdById !== user.id)) ||
            (retail
              ? previous.currency !== retail.currency ||
                previous.businessCustomerId !==
                  (retail.businessCustomerId ?? null)
              : false) ||
            (products &&
              (recorded.length !== items.length ||
                recorded.some(
                  (line, index) =>
                    line.referenceId !== items[index]?.productId ||
                    line.quantity !== items[index]?.quantity ||
                    (items[index]?.expectedUnitAmountMinor !== undefined &&
                      line.unitAmountMinor.toString() !==
                        salesTicket.discountedUnit(
                          items[index]!.expectedUnitAmountMinor!,
                          discountPercent,
                        )),
                )))
          )
            throw new ConflictException(
              "Appointment ticket already issued with different products",
            );
          return { ticket: this.ticketReceipt(previous) };
        }
        if (retail?.businessCustomerId) {
          const customer = await tx.businessCustomer.findFirst({
            where: {
              id: retail.businessCustomerId,
              businessId,
              archivedAt: null,
            },
            select: { id: true },
          });
          if (!customer)
            throw new NotFoundException("Business customer not found");
        }
        const appointment = retail
          ? null
          : await tx.appointment.findFirst({
              where: { id: appointmentId, businessId, status: "COMPLETED" },
              select: {
                currency: true,
                price: true,
                serviceId: true,
                bookingLabel: true,
                bookedServiceLines: true,
                requestedProducts: true,
                additionalServiceIds: true,
                businessCustomerId: true,
                service: { select: { name: true } },
              },
            });
        if (!retail && !appointment)
          throw new NotFoundException("Completed appointment not found");
        const currency = retail?.currency ?? appointment!.currency;
        if (expectedCurrency !== undefined && currency !== expectedCurrency)
          throw new ConflictException("Ticket currency changed");
        if (discountPercent !== undefined) {
          if (
            currency !== "TRY" ||
            !Number.isInteger(discountPercent) ||
            discountPercent < 1 ||
            discountPercent > 99
          )
            throw new BadRequestException("Invalid ticket discount");
          if (
            appointmentId &&
            (await this.appointmentCharges(tx, businessId, appointmentId))
              .length
          )
            throw new ConflictException("Cannot discount after collection");
        }
        const serviceLine = appointment && {
          position: 1,
          kind: "SERVICE",
          referenceId: appointment.serviceId,
          label: appointment.bookingLabel ?? appointment.service.name,
          quantity: 1,
          unitAmountMinor: await this.appointmentAmount(tx, appointment),
        };
        const lines = serviceLine ? [serviceLine] : [];
        // Use only the transaction's booked amounts. Older appointments remain a single line.
        if (
          appointment &&
          serviceLine &&
          appointment.bookedServiceLines != null
        ) {
          const ids = [
            appointment.serviceId,
            ...appointment.additionalServiceIds,
          ];
          const parts = appointment.bookedServiceLines;
          if (
            !Array.isArray(parts) ||
            parts.length !== ids.length ||
            (ids.length === 1 &&
              !(
                parts[0] &&
                typeof parts[0] === "object" &&
                !Array.isArray(parts[0]) &&
                typeof parts[0].quantity === "number" &&
                parts[0].quantity > 1
              )) ||
            ids.length < 1 ||
            ids.length > 4 ||
            new Set(ids).size !== ids.length
          )
            throw new ConflictException("Invalid booked services");
          lines.length = 0;
          for (const [i, part] of parts.entries()) {
            if (
              !part ||
              typeof part !== "object" ||
              Array.isArray(part) ||
              part.serviceId !== ids[i] ||
              (part.quantity !== undefined &&
                (typeof part.quantity !== "number" ||
                  !Number.isInteger(part.quantity) ||
                  part.quantity < 1 ||
                  part.quantity > 999)) ||
              typeof part.name !== "string" ||
              !part.name.trim() ||
              part.name.length > 500 ||
              typeof part.price !== "string" ||
              !/^\d{1,10}\.\d{2}$/.test(part.price)
            )
              throw new ConflictException("Invalid booked service price");
            lines.push({
              position: i + 1,
              kind: "SERVICE",
              referenceId: ids[i]!,
              label: part.name,
              quantity: typeof part.quantity === "number" ? part.quantity : 1,
              unitAmountMinor: await this.appointmentAmount(tx, {
                currency,
                price: part.price,
              }),
            });
          }
          if (this.ticketTotal(lines) !== serviceLine.unitAmountMinor)
            throw new ConflictException(
              "Service prices do not match appointment",
            );
        }
        const quote = order ? orderedProducts(order.products) : undefined;
        const requested = appointment
          ? bookingBasket.productSelection(appointment.requestedProducts)
              .requestedProducts
          : undefined;
        if (
          order &&
          !(await tx.business.findFirst({
            where: {
              id: businessId,
              status: "ACTIVE",
              currency,
              isPublic: true,
            },
            select: { id: true },
          }))
        )
          throw new ConflictException("Store unavailable");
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
          if (product.currency !== currency)
            throw new ConflictException(
              "Product currency does not match ticket",
            );
          if (
            quote &&
            (!product.isPublic ||
              !product.price.equals(
                quote.find((q) => q.productId === item.productId)!.price,
              ))
          )
            throw new ConflictException("Ordered product or price changed");
          const requestedVariant = (quote ?? requested)?.find(
            (line) => line.productId === item.productId,
          )?.expectedVariant;
          if (
            requestedVariant !== undefined &&
            publicProductVariant(product).variantKey !== requestedVariant
          )
            throw new ConflictException(
              "Selected product variant changed; verify the product before sale",
            );
          const unitAmountMinor = await this.appointmentAmount(tx, product);
          if (unitAmountMinor <= 0n)
            throw new ConflictException("Product has no collectible price");
          if (
            item.expectedRevision !== undefined &&
            (product.revision !== item.expectedRevision ||
              unitAmountMinor.toString() !== item.expectedUnitAmountMinor)
          )
            throw new ConflictException(
              "Product price or stock changed; reload and confirm again",
            );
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
                  retail
                    ? "retail-ticket-product"
                    : "appointment-ticket-product",
                  retail?.requestId ?? appointmentId,
                  product.id,
                ]),
              ),
              requestHash: hash(JSON.stringify([product.id, item.quantity])),
              response: {
                kind: retail
                  ? "RETAIL_TICKET_PRODUCT"
                  : "APPOINTMENT_TICKET_PRODUCT",
                ...(retail
                  ? { retailRequestId: retail.requestId }
                  : { appointmentId: appointmentId! }),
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
              reason: retail
                ? "RETAIL_TICKET_PRODUCT"
                : "APPOINTMENT_TICKET_PRODUCT",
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
        let discountMinor = 0n;
        if (discountPercent) {
          // Cumulative rounding preserves the single quoted service total to the kuruş.
          let serviceGross = 0n,
            serviceNet = 0n;
          for (const line of lines) {
            let net: bigint;
            if (line.kind === "SERVICE") {
              serviceGross += line.unitAmountMinor;
              const throughLine = BigInt(
                salesTicket.discountedUnit(
                  serviceGross.toString(),
                  discountPercent,
                ),
              );
              net = throughLine - serviceNet;
              serviceNet = throughLine;
            } else {
              net = BigInt(
                salesTicket.discountedUnit(
                  line.unitAmountMinor.toString(),
                  discountPercent,
                ),
              );
            }
            if (net <= 0n)
              throw new ConflictException(
                "Discount leaves no collectible balance",
              );
            discountMinor +=
              (line.unitAmountMinor - net) * BigInt(line.quantity);
            line.unitAmountMinor = net;
          }
          if (!discountMinor || discountMinor >= 10n ** 18n)
            throw new ConflictException("Invalid rounded discount");
        }
        const ticket = await tx.appointmentTicket.create({
          data: {
            businessId,
            appointmentId,
            retailRequestId: retail?.requestId,
            ...(discountPercent ? { discountPercent, discountMinor } : {}),
            businessCustomerId: retail
              ? retail.businessCustomerId
              : appointment?.businessCustomerId,
            currency,
            createdById: user.id,
            lines: {
              create: lines.length === 1 ? lines[0]! : lines,
            },
          },
          include: { lines: { orderBy: { position: "asc" } } },
        });
        if (order) {
          // Cancellation races this compare-and-set. A lost race rolls back the ticket and every movement.
          const claimed = await tx.productOrder.updateMany({
            where: {
              id: order.id,
              businessId,
              status: "PENDING",
              ticketId: null,
              requestHash: order.requestHash,
            },
            data: { status: "DELIVERED", ticketId: ticket.id },
          });
          if (claimed.count !== 1)
            throw new ConflictException("Order no longer pending");
          await tx.auditLog.create({
            data: {
              businessId,
              actorId: user.id,
              actorType: "USER",
              action: "product_order.deliver",
              resourceType: "ProductOrder",
              resourceId: order.id,
              result: "SUCCEEDED",
              metadata: { ticketId: ticket.id },
            },
          });
        }
        if (operator)
          await tx.auditLog.create({
            data: {
              businessId,
              actorId: user.id,
              actorType: "USER",
              action: "financial.operator_service_ticket_issued",
              resourceType: "AppointmentTicket",
              resourceId: ticket.id,
              result: "SUCCEEDED",
            },
          });
        if (discountPercent)
          await tx.auditLog.create({
            data: {
              businessId,
              actorId: user.id,
              actorType: "USER",
              action: "financial.ticket_discount",
              resourceType: "AppointmentTicket",
              resourceId: ticket.id,
              result: "SUCCEEDED",
              metadata: {
                discountPercent,
                discountMinor: discountMinor.toString(),
                currency,
              },
            },
          });
        return { ticket: this.ticketReceipt(ticket) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private ticketReceipt(
    ticket: Prisma.AppointmentTicketGetPayload<Record<string, never>> & {
      lines: (Prisma.AppointmentTicketLineGetPayload<Record<string, never>> & {
        returns?: Array<{ quantity: number }>;
      })[];
    },
  ) {
    return {
      id: ticket.id,
      businessId: ticket.businessId,
      appointmentId: ticket.appointmentId,
      retailRequestId: ticket.retailRequestId,
      businessCustomerId: ticket.businessCustomerId,
      currency: ticket.currency,
      createdAt: ticket.createdAt,
      ...(ticket.discountPercent
        ? {
            discountPercent: ticket.discountPercent,
            discountMinor: ticket.discountMinor!.toString(),
          }
        : {}),
      lines: ticket.lines.map((line) => ({
        position: line.position,
        kind: line.kind,
        referenceId: line.referenceId,
        label: line.label,
        quantity: line.quantity,
        returnedQuantity:
          line.returns?.reduce((total, item) => total + item.quantity, 0) ?? 0,
        unitAmountMinor: line.unitAmountMinor.toString(),
      })),
    };
  }

  async staffPaymentIntegrity(
    user: AuthenticatedUser,
    businessId: string,
    days = 30,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    if (!Number.isInteger(days) || days < 1 || days > 366)
      throw new BadRequestException("Invalid staff payment audit period");
    const until = new Date();
    const from = new Date(until.getTime() - days * 86_400_000);
    const currencies = await staffPaymentIntegrity(
      this.db,
      businessId,
      from,
      until,
    );
    return {
      businessId,
      from: from.toISOString(),
      until: until.toISOString(),
      evidence: "RECORDED_PAYMENTS_ONLY",
      currencies,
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
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const grants = await tx.financialCreditGrant.findMany({
          where: { businessId },
          include: { consumptions: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
        });
        const rewards = await tx.growthReward.findMany({
          where: {
            businessId,
            creditGrantId: { in: grants.map((grant) => grant.id) },
          },
        });
        const asOf = new Date();
        return grants.map((grant) => ({
          ...grant,
          amountMinor: grant.amountMinor.toString(),
          consumptions: grant.consumptions.map((consumption) => ({
            ...consumption,
            amountMinor: consumption.amountMinor.toString(),
          })),
          ...describeCreditGrant(
            grant,
            rewards.filter((reward) => reward.creditGrantId === grant.id),
            asOf,
          ),
        }));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }
  async processPaymentWebhook(
    provider: PaymentProvider,
    rawBody: Buffer,
    signature: string,
  ) {
    const event = await provider.verifyAndParseWebhook(rawBody, signature);
    return this.recordVerifiedPaymentWebhook(event, rawBody);
  }

  async recordVerifiedPaymentWebhook(
    event: VerifiedPaymentWebhook,
    verifiedBody?: Buffer,
  ) {
    if (
      ![
        event?.eventId,
        event?.type,
        event?.tenantReference,
        event?.resourceReference,
      ].every(
        (value) => typeof value === "string" && value.trim().length > 0,
      ) ||
      verifiedBody?.length === 0
    )
      throw new BadRequestException("Invalid payment webhook event");
    // The normalized terminal contract intentionally excludes unrelated customer details.
    const payloadHash = createHash("sha256")
      .update(
        verifiedBody ??
          JSON.stringify([
            event.eventId,
            event.type,
            event.tenantReference,
            event.resourceReference,
          ]),
      )
      .digest("hex");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `payment-webhook:${event.eventId}`,
      );
      const existing = await tx.paymentWebhookEvent.findFirst({
        where: { eventId: event.eventId },
      });
      if (existing) {
        if (
          existing.businessId !== event.tenantReference ||
          existing.eventType !== event.type ||
          existing.resourceReference !== event.resourceReference ||
          (existing.payloadHash !== "verified-by-provider" &&
            existing.payloadHash !== payloadHash)
        )
          throw new ConflictException(
            "Payment webhook replay payload mismatch",
          );
        return existing;
      }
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
          payloadHash,
        },
      });
    });
  }
}
export interface VerifiedPaymentWebhook {
  eventId: string;
  type: string;
  tenantReference: string;
  resourceReference: string;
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
  ): Promise<VerifiedPaymentWebhook>;
}
