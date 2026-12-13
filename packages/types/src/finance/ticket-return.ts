import type { MvpApiClient } from "../mvp-client.js";
import { object, minor, resourceId } from "./financial-cash.js";
import {
  parseTicket,
  METHODS,
  type CollectionScope,
  type Method,
} from "./appointment-collection.js";
export type ReturnCommand = {
  requestId: string;
  position: number;
  quantity: number;
  restock: boolean;
  reason: string;
  allocations: { originalEntryId: string; amountMinor: string }[];
};
export function parseRefundEvidence(
  input: unknown,
  scope: CollectionScope,
  ticketId: string,
) {
  const r = object(input);
  if (
    r.businessId !== scope.businessId ||
    r.ticketId !== ticketId ||
    r.currency !== "TRY" ||
    !Array.isArray(r.charges) ||
    r.charges.length > 50
  )
    throw new Error("Invalid refund evidence");
  const ticket = parseTicket({ ticket: r.ticket }, scope, "TRY");
  if (!ticket || ticket.id !== ticketId)
    throw new Error("Invalid return ticket");
  const seen = new Set<string>();
  const charges = r.charges.map((value: unknown) => {
    const c = object(value);
    if (
      !resourceId(c.id) ||
      seen.has(c.id) ||
      !METHODS.some((method) => method === c.method)
    )
      throw new Error("Invalid original charge");
    seen.add(c.id);
    const collected = minor(c.collectedMinor),
      refunded = minor(c.refundedMinor),
      refundable = minor(c.refundableMinor);
    if (BigInt(collected) - BigInt(refunded) !== BigInt(refundable))
      throw new Error("Refund evidence mismatch");
    return {
      id: c.id,
      method: c.method as Method,
      collectedMinor: collected,
      refundedMinor: refunded,
      refundableMinor: refundable,
    };
  });
  return { ticket, charges, unpaidMinor: minor(r.unpaidMinor) };
}
export type RefundEvidence = ReturnType<typeof parseRefundEvidence>;
export function validateReturn(
  evidence: RefundEvidence,
  command: ReturnCommand,
) {
  const line = evidence.ticket.lines.find(
    (l) => l.position === command.position,
  );
  if (
    !line ||
    !Number.isInteger(command.quantity) ||
    command.quantity < 1 ||
    command.quantity > line.quantity - line.returnedQuantity ||
    (command.restock && line.kind !== "PRODUCT") ||
    !resourceId(command.requestId) ||
    !command.reason.trim() ||
    command.reason.length > 500 ||
    command.allocations.length > 20 ||
    new Set(command.allocations.map((p) => p.originalEntryId)).size !==
      command.allocations.length
  )
    throw new Error("İade bilgilerini kontrol edin.");
  let refund = 0n;
  for (const part of command.allocations) {
    const charge = evidence.charges.find((c) => c.id === part.originalEntryId);
    if (
      !charge ||
      !/^[1-9]\d{0,17}$/.test(part.amountMinor) ||
      BigInt(part.amountMinor) > BigInt(charge.refundableMinor)
    )
      throw new Error("İade tahsilat tutarını aşıyor.");
    refund += BigInt(part.amountMinor);
  }
  const total = BigInt(line.unitAmountMinor) * BigInt(command.quantity),
    waived = total - refund;
  if (total <= 0n || waived < 0n || waived > BigInt(evidence.unpaidMinor))
    throw new Error("İade ve iptal tutarları kalan bakiyeyle uyuşmuyor.");
  return { refundMinor: refund.toString(), waivedMinor: waived.toString() };
}
export async function readRefundEvidence(
  api: Pick<MvpApiClient, "request">,
  scope: CollectionScope,
  ticketId: string,
) {
  if (
    !resourceId(scope.businessId) ||
    !resourceId(ticketId) ||
    (scope.retail
      ? ticketId !== scope.ticketId
      : !resourceId(scope.appointmentId))
  )
    throw new Error("Invalid refund scope");
  return parseRefundEvidence(
    await api.request<unknown>(
      "/businesses/" +
        scope.businessId +
        "/financial/tickets/" +
        ticketId +
        "/refund-evidence",
    ),
    scope,
    ticketId,
  );
}
export async function writeTicketReturn(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  ticketId: string,
  command: ReturnCommand,
  expectedWaivedMinor: string,
) {
  if (
    !resourceId(businessId) ||
    !resourceId(ticketId) ||
    !resourceId(command.requestId) ||
    !Number.isInteger(command.position) ||
    command.position < 1 ||
    command.position > 21
  )
    throw new Error("Invalid return scope");
  const { position, ...body } = command;
  const r = object(
    await api.request<unknown>(
      "/businesses/" +
        businessId +
        "/financial/tickets/" +
        ticketId +
        "/lines/" +
        position +
        "/returns",
      "POST",
      body,
    ),
  );
  if (
    !resourceId(r.id) ||
    r.businessId !== businessId ||
    r.ticketId !== ticketId ||
    r.position !== position ||
    r.quantity !== command.quantity ||
    r.restocked !== command.restock ||
    r.waivedMinor !== expectedWaivedMinor
  )
    throw new Error("Return receipt mismatch");
  return { id: r.id };
}
