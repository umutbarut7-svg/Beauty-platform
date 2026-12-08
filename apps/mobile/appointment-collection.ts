import type { MvpApiClient } from "@beauty-platform/types";
import { object, resourceId, minor, currencyCode } from "./financial-cash";
export const METHODS = ["CASH", "POS", "BANK_TRANSFER"] as const;
export type Method = typeof METHODS[number];
const method = (value: unknown): value is Method => METHODS.some(item => item === value);
type Scope = { businessId: string; appointmentId: string };
function base(scope: Scope) {
  if (!resourceId(scope.businessId) || !resourceId(scope.appointmentId)) throw new Error("Invalid collection scope");
  return "/businesses/" + scope.businessId + "/financial/appointments/" + scope.appointmentId;
}
function receipt(input: unknown, scope: Scope, currency: string) {
  const r = object(input);
  if (!resourceId(r.id) || r.businessId !== scope.businessId || r.appointmentId !== scope.appointmentId ||
      r.currency !== currency || !(r.method === null || method(r.method)))
    throw new Error("Invalid collection receipt");
  return { id: r.id, method: r.method, amountMinor: minor(r.amountMinor) };
}
export function parseCollection(input: unknown, scope: Scope) {
  const r = object(input);
  if (r.businessId !== scope.businessId || r.appointmentId !== scope.appointmentId || !Array.isArray(r.items) || r.items.length > 50)
    throw new Error("Invalid collection scope");
  const currency = currencyCode(r.currency);
  const items = r.items.map(value => receipt(value, scope, currency));
  if (new Set(items.map(row => row.id)).size !== items.length) throw new Error("Duplicate collection entry");
  return { currency, remainingMinor: minor(r.remainingMinor), items };
}
export function parseTicket(input: unknown, scope: Scope, currency: string) {
  const wrapper = object(input);
  if (wrapper.ticket === null) return null;
  const r = object(wrapper.ticket);
  if (!resourceId(r.id) || r.businessId !== scope.businessId || r.appointmentId !== scope.appointmentId ||
      r.currency !== currency || !Array.isArray(r.lines) || r.lines.length < 1 || r.lines.length > 21)
    throw new Error("Invalid ticket scope");
  const lines = r.lines.map((input: unknown, index: number) => {
    const line = object(input);
    if (line.position !== index + 1 || (line.kind !== "SERVICE" && line.kind !== "PRODUCT") ||
        typeof line.label !== "string" || !line.label.trim() || line.label.length > 500 ||
        typeof line.quantity !== "number" || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 1000 ||
        typeof line.returnedQuantity !== "number" || !Number.isInteger(line.returnedQuantity) ||
        line.returnedQuantity < 0 || line.returnedQuantity > line.quantity)
      throw new Error("Invalid ticket line");
    return { position: index + 1, kind: line.kind, label: line.label, quantity: line.quantity,
      returnedQuantity: line.returnedQuantity, unitAmountMinor: minor(line.unitAmountMinor) };
  });
  if (lines[0]?.kind !== "SERVICE" || lines[0]?.quantity !== 1 || lines.slice(1).some(line => line.kind !== "PRODUCT"))
    throw new Error("Invalid appointment ticket");
  return { id: r.id, lines };
}
export async function readAppointmentCollection(api: Pick<MvpApiClient, "request">, scope: Scope) {
  const path = base(scope);
  const collection = parseCollection(await api.request<unknown>(path + "/collection"), scope);
  const ticket = parseTicket(await api.request<unknown>(path + "/ticket"), scope, collection.currency);
  return { ...collection, ticket };
}
export type CollectionSnapshot = Awaited<ReturnType<typeof readAppointmentCollection>>;
export type CollectionCommand = { method: Method; amountMinor: string; requestId: string };
export async function writeCollection(api: Pick<MvpApiClient, "request">, scope: Scope, command: CollectionCommand) {
  const path = base(scope);
  if (!method(command.method) || !/^[1-9]\d{0,17}$/.test(command.amountMinor) || !resourceId(command.requestId))
    throw new Error("Invalid collection command");
  const value = receipt(await api.request<unknown>(path + "/collection", "POST", command), scope, "TRY");
  if (value.method !== command.method || value.amountMinor !== command.amountMinor)
    throw new Error("Collection receipt mismatch");
  return value;
}
