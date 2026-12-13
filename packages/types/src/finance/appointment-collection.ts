import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId, minor, currencyCode } from "./financial-cash.js";
export const METHODS = ["CASH", "POS", "BANK_TRANSFER"] as const;
export type Method = (typeof METHODS)[number];
const method = (value: unknown): value is Method =>
  METHODS.some((item) => item === value);
export type CollectionScope =
  | { businessId: string; appointmentId: string; retail?: false }
  | { businessId: string; ticketId: string; retail: true };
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
  if (!resourceId(scope.businessId) || !resourceId(saleId(scope)))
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
  return { id: r.id, method: r.method, amountMinor: minor(r.amountMinor) };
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
      ? r.appointmentId !== null || r.id !== scope.ticketId
      : r.appointmentId !== scope.appointmentId) ||
    r.currency !== currency ||
    !Array.isArray(r.lines) ||
    r.lines.length < 1 ||
    r.lines.length > (scope.retail ? 20 : 21)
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
  if (
    scope.retail
      ? lines.some((line) => line.kind !== "PRODUCT")
      : lines[0]?.kind !== "SERVICE" ||
        lines[0]?.quantity !== 1 ||
        lines.slice(1).some((line) => line.kind !== "PRODUCT")
  )
    throw new Error("Invalid appointment ticket");
  return { id: r.id, lines };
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
