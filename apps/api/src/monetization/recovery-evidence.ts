import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../database/prisma.service.js";
import { parseCashRecoveryCommand } from "./cash-recovery.service.js";
import { parseSalesCommand } from "./sales-recovery.service.js";
export type EvidenceRow = {
  id: string;
  businessId: string;
  actorId: string;
  requestId: string;
  domain: string;
  command: Prisma.JsonValue;
  createdAt: Date;
};
export type Evidence = {
  status: "RECORDED" | "NOT_FOUND" | "MISMATCH" | "UNSUPPORTED";
  resultId: string | null;
};
const missing: Evidence = { status: "NOT_FOUND", resultId: null };
const mismatch: Evidence = { status: "MISMATCH", resultId: null };
const unsupported: Evidence = { status: "UNSUPPORTED", resultId: null };
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
function proof(
  row: { id: string; createdAt: Date } | null,
  prepared: EvidenceRow,
  valid: boolean,
): Evidence {
  if (!row) return missing;
  return valid && row.createdAt >= prepared.createdAt
    ? { status: "RECORDED", resultId: row.id }
    : mismatch;
}
// Positive evidence only. No missing row, stale record, or operator statement
// permits unlocking. This establishes internal records, not physical payment.
export async function recoveryEvidence(
  tx: PrismaService,
  row: EvidenceRow,
): Promise<Evidence> {
  const { businessId, actorId } = row,
    key = "sales-" + row.id;
  if (row.domain === "CASH") {
    const c = parseCashRecoveryCommand(row.command);
    if (c.kind === "open") {
      const s = await tx.cashShift.findFirst({
        where: { businessId, openingRequestId: row.requestId },
      });
      return proof(
        s ? { id: s.id, createdAt: s.openedAt } : null,
        row,
        !!s &&
          s.openedById === actorId &&
          s.currency === "TRY" &&
          s.openingMinor === BigInt(c.amountMinor),
      );
    }
    if (c.kind === "close") {
      const s = await tx.cashShift.findFirst({
        where: { businessId, id: c.shiftId },
      });
      if (!s?.closedAt) return missing;
      return proof(
        { id: s.id, createdAt: s.closedAt },
        row,
        s.closedById === actorId &&
          s.currency === "TRY" &&
          s.countedClosingMinor === BigInt(c.countedMinor) &&
          s.expectedClosingMinor !== null &&
          s.closingVarianceMinor ===
            BigInt(c.countedMinor) - s.expectedClosingMinor &&
          s.closingVarianceReason ===
            (s.closingVarianceMinor === 0n ? null : c.varianceReason || null),
      );
    }
    const m = await tx.cashDrawerMovement.findFirst({
      where: { businessId, requestId: row.requestId },
    });
    return proof(
      m,
      row,
      !!m &&
        m.actorId === actorId &&
        m.currency === "TRY" &&
        m.shiftId === c.shiftId &&
        m.direction === c.direction &&
        m.amountMinor === BigInt(c.amountMinor) &&
        m.reason === c.reason,
    );
  }
  if (row.domain !== "SALES") return unsupported;
  const c = parseSalesCommand(row.command);
  if (c.kind === "collection") {
    const e = await tx.financialLedgerEntry.findFirst({
      where: {
        businessId,
        idempotencyKey:
          (c.retail ? "retail-installment" : "appointment-installment") +
          ":" +
          c.saleId +
          ":" +
          key,
      },
    });
    if (!e) return missing;
    if (
      c.method === "CASH" &&
      (!e.cashShiftId ||
        !(await tx.cashShift.findFirst({
          where: { businessId, id: e.cashShiftId, currency: "TRY" },
          select: { id: true },
        })))
    )
      return mismatch;
    return proof(
      e,
      row,
      e.actorId === actorId &&
        e.currency === "TRY" &&
        e.type === "CHARGE" &&
        e.sourceId === c.saleId &&
        e.sourceType === (c.retail ? "RETAIL_TICKET" : "APPOINTMENT") &&
        e.tenderMethod === c.method &&
        BigInt(e.amountMinor) === BigInt(c.amountMinor) &&
        (c.method === "CASH" || e.cashShiftId === null),
    );
  }
  if (c.kind === "ticket") {
    const t = await tx.appointmentTicket.findFirst({
      where: {
        businessId,
        ...(c.appointmentId
          ? { appointmentId: c.appointmentId }
          : { retailRequestId: key }),
      },
      include: { lines: true },
    });
    if (!t) return missing;
    const products = t.lines.filter((l) => l.kind === "PRODUCT");
    if (
      t.createdById !== actorId ||
      t.currency !== "TRY" ||
      t.appointmentId !== c.appointmentId ||
      (c.appointmentId === null &&
        t.businessCustomerId !== c.businessCustomerId) ||
      products.length !== c.products.length ||
      !c.products.every((p) =>
        products.some(
          (l) =>
            l.referenceId === p.productId &&
            l.quantity === p.quantity &&
            l.unitAmountMinor === BigInt(p.expectedUnitAmountMinor),
        ),
      )
    )
      return mismatch;
    // A product ticket must have every original linked OUT movement, not merely
    // a matching ticket total. Later returns do not invalidate this proof.
    for (const p of c.products) {
      const op = await tx.inventoryOperation.findFirst({
        where: {
          businessId,
          keyHash: hash([
            c.appointmentId
              ? "appointment-ticket-product"
              : "retail-ticket-product",
            c.appointmentId ?? key,
            p.productId,
          ]),
        },
        include: { movement: true },
      });
      const movement = op?.movement;
      if (
        !op ||
        op.actorId !== actorId ||
        op.type !== "MOVEMENT" ||
        op.requestHash !== hash([p.productId, p.quantity]) ||
        op.createdAt < row.createdAt ||
        !movement ||
        movement.businessId !== businessId ||
        movement.productId !== p.productId ||
        movement.direction !== "OUT" ||
        !movement.quantity.eq(p.quantity) ||
        movement.reason !==
          (c.appointmentId
            ? "APPOINTMENT_TICKET_PRODUCT"
            : "RETAIL_TICKET_PRODUCT")
      )
        return mismatch;
    }
    return proof(t, row, true);
  }
  if (c.kind === "return") {
    const r = await tx.ticketLineReturn.findFirst({
      where: { businessId, requestId: key },
      include: {
        ticket: { select: { currency: true, appointmentId: true } },
        line: {
          select: { kind: true, referenceId: true, unitAmountMinor: true },
        },
        refunds: true,
      },
    });
    if (!r) return missing;
    const allocations = [...c.allocations].sort((a, b) =>
      a.originalEntryId.localeCompare(b.originalEntryId, "en"),
    );
    if (
      r.actorId !== actorId ||
      r.ticketId !== c.ticketId ||
      r.position !== c.position ||
      r.quantity !== c.quantity ||
      r.restocked !== c.restock ||
      r.reason !== c.reason ||
      r.ticket.currency !== "TRY" ||
      r.waivedMinor !== BigInt(c.waivedMinor) ||
      r.requestHash !==
        hash([
          c.ticketId,
          c.position,
          c.quantity,
          c.restock,
          c.reason,
          allocations.map((a) => [a.originalEntryId, a.amountMinor]),
        ]) ||
      r.refunds.length !== allocations.length ||
      r.line.unitAmountMinor * BigInt(c.quantity) !==
        r.waivedMinor +
          allocations.reduce((n, a) => n + BigInt(a.amountMinor), 0n)
    )
      return mismatch;
    for (const a of allocations) {
      const refund = r.refunds.find(
        (f) => f.originalEntryId === a.originalEntryId,
      );
      if (
        !refund ||
        refund.businessId !== businessId ||
        refund.actorId !== actorId ||
        refund.currency !== "TRY" ||
        refund.amountMinor !== BigInt(a.amountMinor) ||
        refund.reason !== c.reason ||
        refund.idempotencyKey !==
          "ticket-return:" + r.id + ":" + a.originalEntryId
      )
        return mismatch;
      const original = await tx.financialLedgerEntry.findFirst({
        where: {
          businessId,
          id: a.originalEntryId,
          type: "CHARGE",
          currency: "TRY",
          sourceId: r.ticket.appointmentId ?? r.ticketId,
          sourceType: {
            in: r.ticket.appointmentId
              ? ["APPOINTMENT", "BOOKING"]
              : ["RETAIL_TICKET"],
          },
        },
      });
      const reversal = await tx.financialLedgerEntry.findFirst({
        where: { businessId, id: refund.ledgerEntryId },
      });
      if (
        !original?.tenderMethod ||
        !reversal ||
        reversal.type !== "REFUND" ||
        reversal.reversalOfId !== a.originalEntryId ||
        reversal.sourceType !== "REFUND" ||
        reversal.sourceId !== a.originalEntryId ||
        reversal.currency !== "TRY" ||
        reversal.actorId !== actorId ||
        reversal.tenderMethod !== original.tenderMethod ||
        reversal.idempotencyKey !== "ledger:" + refund.idempotencyKey ||
        BigInt(reversal.amountMinor) !== BigInt(a.amountMinor)
      )
        return mismatch;
      if (
        original.tenderMethod === "CASH" &&
        (!reversal.cashShiftId ||
          !(await tx.cashShift.findFirst({
            where: { businessId, id: reversal.cashShiftId, currency: "TRY" },
            select: { id: true },
          })))
      )
        return mismatch;
    }
    if (c.restock) {
      const op = await tx.inventoryOperation.findFirst({
        where: { businessId, keyHash: hash(["ticket-return", r.id]) },
        include: { movement: true },
      });
      if (
        r.line.kind !== "PRODUCT" ||
        !op ||
        op.actorId !== actorId ||
        op.requestHash !== r.requestHash ||
        op.type !== "MOVEMENT" ||
        op.movement?.businessId !== businessId ||
        op.movement.productId !== r.line.referenceId ||
        op.movement.direction !== "IN" ||
        !op.movement.quantity.eq(c.quantity) ||
        op.movement.reason !== "TICKET_RETURN"
      )
        return mismatch;
    }
    return proof(r, row, true);
  }
  if (c.kind === "staff-rate") {
    const r = await tx.staffCommissionRate.findFirst({
      where: { businessId, requestId: key },
    });
    return proof(
      r ? { id: r.id, createdAt: r.effectiveAt } : null,
      row,
      !!r &&
        r.staffId === c.staffId &&
        r.actorId === actorId &&
        r.basisPoints === c.basisPoints &&
        r.reason === c.reason,
    );
  }
  // Raw SQL is parameterized; existing staff financial services use the same
  // tables and immutable business/appointment/request/payment identities.
  type Earning = {
    id: string;
    currency: string;
    amountMinor: bigint;
    actorId: string;
    reason: string;
    appointmentId: string | null;
    createdAt: Date;
  };
  if (c.kind === "staff-commission" || c.kind === "staff-bonus") {
    const rows: Earning[] = await tx.$queryRawUnsafe(
      'SELECT id,currency,"amountMinor","actorId",reason,"appointmentId","createdAt" FROM "StaffEarning" WHERE "businessId"=$1 AND "staffId"=$2 AND ' +
        (c.kind === "staff-commission"
          ? '"appointmentId"=$3'
          : '"requestId"=$3'),
      businessId,
      c.staffId,
      c.kind === "staff-commission" ? c.appointmentId : key,
    );
    const e = rows[0] ?? null;
    return proof(
      e,
      row,
      rows.length === 1 &&
        !!e &&
        e.currency === "TRY" &&
        e.actorId === actorId &&
        e.amountMinor > 0n &&
        (c.kind === "staff-commission"
          ? e.appointmentId === c.appointmentId
          : e.appointmentId === null &&
            e.amountMinor === BigInt(c.amountMinor) &&
            e.reason === c.reason),
    );
  }
  const rows: Array<{
    id: string;
    createdAt: Date;
    currency: string;
    amountMinor: bigint;
    method: string;
    reference: string;
    actorId: string;
    drawerId: string | null;
  }> = await tx.$queryRawUnsafe(
    'SELECT e.id,e.currency,e."amountMinor",p.method,p.reference,p."actorId",p."drawerId",p."createdAt" FROM "StaffEarning" e JOIN "StaffEarningPayment" p ON p."businessId"=e."businessId" AND p."earningId"=e.id WHERE e."businessId"=$1 AND e."staffId"=$2 AND e.id=$3',
    businessId,
    c.staffId,
    c.earningId,
  );
  const p = rows[0];
  if (!p) return missing;
  if (
    rows.length !== 1 ||
    p.currency !== "TRY" ||
    p.amountMinor !== BigInt(c.amountMinor) ||
    p.actorId !== actorId ||
    p.method !== c.method ||
    p.reference !== c.reference
  )
    return mismatch;
  if (c.method === "CASH") {
    const m = p.drawerId
      ? await tx.cashDrawerMovement.findFirst({
          where: { businessId, id: p.drawerId },
        })
      : null;
    if (
      !m ||
      m.actorId !== actorId ||
      m.currency !== "TRY" ||
      m.direction !== "OUT" ||
      m.amountMinor !== p.amountMinor ||
      m.requestId !== "staff-payment:" + c.earningId ||
      m.reason !== "Personel ödemesi · " + c.earningId
    )
      return mismatch;
  } else if (p.drawerId !== null) return mismatch;
  return proof(p, row, true);
}
