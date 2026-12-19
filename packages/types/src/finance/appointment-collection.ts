import { parseDiscount, validTicketOrder } from "./sales-ticket.js";
import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId, minor, currencyCode } from "./financial-cash.js";
export const METHODS = ["CASH", "POS", "BANK_TRANSFER"] as const;
export type Method = (typeof METHODS)[number];
const method = (value: unknown): value is Method =>
  METHODS.some((item) => item === value);
export type CollectionScope =
  | { businessId: string; appointmentId: string; retail?: false }
  | {
      businessId: string;
      ticketId: string;
      retail: true;
      expectedCustomerId?: string;
    };
type Scope = CollectionScope;
function saleId(scope: Scope) {
  return scope.retail ? scope.ticketId : scope.appointmentId;
}
function matchesScope(row: Record<string, unknown>, scope: Scope) {
  return (
    row.businessId === scope.businessId &&
    (scope.retail
      ? row.ticketId === scope.ticketId && row.appointmentId === undefined
      : row.appointmentId === scope.appointmentId && row.ticketId === undefined)
  );
}
function base(scope: Scope) {
  if (
    !resourceId(scope.businessId) ||
    !resourceId(saleId(scope)) ||
    (scope.retail &&
      scope.expectedCustomerId !== undefined &&
      !resourceId(scope.expectedCustomerId))
  )
    throw new Error("Invalid collection scope");
  return (
    "/businesses/" +
    scope.businessId +
    "/financial/" +
    (scope.retail ? "retail-tickets/" : "appointments/") +
    saleId(scope)
  );
}
function receipt(input: unknown, scope: Scope, currency: string) {
  const r = object(input);
  if (
    !resourceId(r.id) ||
    !matchesScope(r, scope) ||
    r.currency !== currency ||
    !(r.method === null || method(r.method))
  )
    throw new Error("Invalid collection receipt");
  if (
    r.revision !== undefined &&
    (typeof r.revision !== "number" ||
      !Number.isSafeInteger(r.revision) ||
      r.revision < 1)
  )
    throw new Error("Invalid correction revision");
  return {
    id: r.id,
    method: r.method,
    amountMinor: minor(r.amountMinor),
    ...(r.revision ? { revision: r.revision } : {}),
  };
}
export function parseCollection(input: unknown, scope: Scope) {
  const r = object(input);
  if (!matchesScope(r, scope) || !Array.isArray(r.items) || r.items.length > 50)
    throw new Error("Invalid collection scope");
  const currency = currencyCode(r.currency);
  const items = r.items.map((value) => receipt(value, scope, currency));
  if (new Set(items.map((row) => row.id)).size !== items.length)
    throw new Error("Duplicate collection entry");
  return { currency, remainingMinor: minor(r.remainingMinor), items };
}
export function parseTicket(input: unknown, scope: Scope, currency: string) {
  const wrapper = object(input);
  if (wrapper.ticket === null) {
    if (scope.retail) throw new Error("Retail ticket missing");
    return null;
  }
  const r = object(wrapper.ticket);
  if (
    !resourceId(r.id) ||
    r.businessId !== scope.businessId ||
    (scope.retail
      ? r.appointmentId !== null ||
        r.id !== scope.ticketId ||
        (scope.expectedCustomerId !== undefined &&
          (!resourceId(scope.expectedCustomerId) ||
            r.businessCustomerId !== scope.expectedCustomerId))
      : r.appointmentId !== scope.appointmentId) ||
    r.currency !== currency ||
    !Array.isArray(r.lines) ||
    r.lines.length < 1 ||
    r.lines.length > (scope.retail ? 20 : 24)
  )
    throw new Error("Invalid ticket scope");
  const lines = r.lines.map((input: unknown, index: number) => {
    const line = object(input);
    if (
      line.position !== index + 1 ||
      (line.kind !== "SERVICE" && line.kind !== "PRODUCT") ||
      typeof line.label !== "string" ||
      !line.label.trim() ||
      line.label.length > 500 ||
      typeof line.quantity !== "number" ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 1000 ||
      typeof line.returnedQuantity !== "number" ||
      !Number.isInteger(line.returnedQuantity) ||
      line.returnedQuantity < 0 ||
      line.returnedQuantity > line.quantity
    )
      throw new Error("Invalid ticket line");
    return {
      position: index + 1,
      kind: line.kind,
      label: line.label,
      quantity: line.quantity,
      returnedQuantity: line.returnedQuantity,
      unitAmountMinor: minor(line.unitAmountMinor),
    };
  });
  if (!validTicketOrder(lines, !!scope.retail))
    throw new Error("Invalid appointment ticket");
  return { id: r.id, lines, ...parseDiscount(r) };
}
export async function readAppointmentCollection(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
) {
  const path = base(scope);
  const collection = parseCollection(
    await api.request<unknown>(path + "/collection"),
    scope,
  );
  const ticket = parseTicket(
    await api.request<unknown>(path + (scope.retail ? "" : "/ticket")),
    scope,
    collection.currency,
  );
  return { ...collection, ticket };
}
export type CollectionSnapshot = Awaited<
  ReturnType<typeof readAppointmentCollection>
>;
export type CollectionCommand = {
  method: Method;
  amountMinor: string;
  requestId: string;
};
export async function writeCollection(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
  command: CollectionCommand,
) {
  const path = base(scope);
  if (
    !method(command.method) ||
    !/^[1-9]\d{0,17}$/.test(command.amountMinor) ||
    !resourceId(command.requestId)
  )
    throw new Error("Invalid collection command");
  const value = receipt(
    await api.request<unknown>(path + "/collection", "POST", command),
    scope,
    "TRY",
  );
  if (
    value.method !== command.method ||
    value.amountMinor !== command.amountMinor
  )
    throw new Error("Collection receipt mismatch");
  return value;
}

export type PaymentRow = CollectionSnapshot["items"][number];
function correctionPath(scope: Scope, row: PaymentRow) {
  base(scope);
  if (!resourceId(row.id)) throw new Error("Geçersiz tahsilat.");
  return (
    "/businesses/" +
    scope.businessId +
    "/financial/collections/" +
    row.id +
    "/corrections"
  );
}
export async function correctTender(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
  row: PaymentRow,
  next: Method,
  reason: string,
) {
  const revision = row.revision ?? 0;
  if (
    !method(row.method) ||
    !method(next) ||
    next === row.method ||
    reason.trim().length < 3 ||
    reason.trim().length > 300 ||
    !/^[1-9]\d{0,17}$/.test(row.amountMinor)
  )
    throw new Error("Yöntemi ve düzeltme nedenini kontrol edin.");
  const requestId = "tender-" + row.id + "-" + revision + "-" + next;
  const path = correctionPath(scope, row);
  const saved = object(
    await api.request(path, "POST", {
      requestId,
      saleId: saleId(scope),
      retail: scope.retail === true,
      amountMinor: row.amountMinor,
      revision,
      priorMethod: row.method,
      method: next,
      reason: reason.trim(),
    }),
  );
  if (
    saved.businessId !== scope.businessId ||
    saved.entryId !== row.id ||
    saved.requestId !== requestId ||
    saved.revision !== revision + 1 ||
    saved.method !== next ||
    saved.priorMethod !== row.method ||
    saved.amountMinor !== row.amountMinor ||
    saved.currency !== "TRY"
  )
    throw new Error("Düzeltme sonucu doğrulanamadı. Tahsilatları yenileyin.");
}
export async function readCorrections(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
  row: PaymentRow,
  before?: number,
) {
  const data = object(
    await api.request(
      correctionPath(scope, row) + (before ? "?before=" + before : ""),
    ),
  );
  if (
    data.businessId !== scope.businessId ||
    data.entryId !== row.id ||
    !Array.isArray(data.items) ||
    data.items.length > 20 ||
    typeof data.hasMore !== "boolean"
  )
    throw new Error("Geçersiz düzeltme geçmişi.");
  const expected = before === undefined ? (row.revision ?? 0) : before - 1;
  if (
    data.items.length !== Math.min(expected, 20) ||
    data.hasMore !== expected > 20
  )
    throw new Error("Tahsilat değişti. Yenileyin.");
  const items = data.items.map((v, i) => {
    const r = object(v);
    if (
      !resourceId(r.actorId) ||
      typeof r.createdAt !== "string" ||
      !Number.isFinite(Date.parse(r.createdAt)) ||
      !method(r.method) ||
      !method(r.priorMethod) ||
      r.method === r.priorMethod ||
      typeof r.reason !== "string" ||
      r.revision !== expected - i
    )
      throw new Error("Düzeltme kanıtı doğrulanamadı.");
    return {
      actorId: r.actorId,
      createdAt: r.createdAt,
      reason: r.reason,
      method: r.method,
      priorMethod: r.priorMethod,
      revision: expected - i,
    };
  });
  return { items, hasMore: data.hasMore };
}
export type CorrectionHistory = Awaited<ReturnType<typeof readCorrections>>;
