import type { MvpApiClient } from "@beauty-platform/types";
export const resourceId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
export function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("Invalid financial response");
  return v as Record<string, unknown>;
}
export function minor(v: unknown, signed = false): string {
  if (typeof v !== "string" || v.length > 40 || !(signed ? /^-?\d+$/ : /^\d+$/).test(v))
    throw new Error("Invalid financial amount");
  return v;
}
export function currencyCode(v: unknown): string {
  if (typeof v !== "string" || !/^[A-Z]{3}$/.test(v)) throw new Error("Invalid currency");
  return v;
}
const time = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
export function parseCashShift(input: unknown, businessId: string, closed: boolean) {
  const r = object(input);
  if (!resourceId(r.id) || r.businessId !== businessId || !time(r.openedAt) ||
      (closed ? !time(r.closedAt) : r.closedAt !== null))
    throw new Error("Invalid cash shift scope");
  const expected = minor(r.expectedClosingMinor, true);
  const counted = closed ? minor(r.countedClosingMinor) : null;
  const variance = closed ? minor(r.closingVarianceMinor, true) : null;
  if (closed && BigInt(counted!) - BigInt(expected) !== BigInt(variance!))
    throw new Error("Invalid cash difference");
  return { id: r.id, currency: currencyCode(r.currency), openedAt: r.openedAt,
    openingMinor: minor(r.openingMinor), expectedClosingMinor: expected,
    countedClosingMinor: counted, closingVarianceMinor: variance };
}
function movement(input: unknown, businessId: string, shiftId: string, currency: string) {
  const r = object(input);
  if (!resourceId(r.id) || r.businessId !== businessId || r.shiftId !== shiftId ||
      r.currency !== currency || (r.direction !== "IN" && r.direction !== "OUT") ||
      !time(r.createdAt) || typeof r.reason !== "string" || r.reason.length > 500)
    throw new Error("Invalid cash movement");
  return { id: r.id, direction: r.direction, amountMinor: minor(r.amountMinor), reason: r.reason, createdAt: r.createdAt };
}
export function parseCashDesk(input: unknown, businessId: string) {
  const r = object(input);
  if (r.businessId !== businessId || !Array.isArray(r.movements) || r.movements.length > 20)
    throw new Error("Invalid cash desk scope");
  const currency = currencyCode(r.currency);
  const current = r.current === null ? null : parseCashShift(r.current, businessId, false);
  const lastClosed = r.lastClosed === null ? null : parseCashShift(r.lastClosed, businessId, true);
  const selected = current ?? lastClosed;
  if ((!selected && r.movements.length) || (current && current.currency !== currency))
    throw new Error("Invalid cash desk currency");
  const movements = selected ? r.movements.map(v => movement(v, businessId, selected.id, selected.currency)) : [];
  if (new Set(movements.map(v => v.id)).size !== movements.length) throw new Error("Duplicate cash movement");
  return { currency, current, lastClosed, movements };
}
export type CashSnapshot = ReturnType<typeof parseCashDesk>;
export async function readCashDesk(api: Pick<MvpApiClient, "request">, businessId: string) {
  if (!resourceId(businessId)) throw new Error("Invalid business");
  return parseCashDesk(await api.request<unknown>("/businesses/" + businessId + "/financial/cash-shift"), businessId);
}
// Initial manual-write acceptance is restricted to TRY (two decimal places).
// Other currencies remain readable; do not infer a market's configured scale.
export function tryMinor(input: string, positive = false): string {
  const value = input.trim();
  if (!/^\d{1,16}(?:[,.]\d{1,2})?$/.test(value)) throw new Error("Tutarı 125,50 biçiminde yazın.");
  const [whole, frac = ""] = value.replace(",", ".").split(".");
  const amount = BigInt(whole!) * 100n + BigInt(frac.padEnd(2, "0"));
  if ((positive && amount === 0n) || amount.toString().length > 18)
    throw new Error("Geçersiz tutar.");
  return amount.toString();
}
export type CashCommand = { kind: "open"; amountMinor: string } |
  { kind: "close"; shiftId: string; countedMinor: string; varianceReason: string };
export async function writeCashCommand(api: Pick<MvpApiClient, "request">, businessId: string, command: CashCommand) {
  if (!resourceId(businessId)) throw new Error("Invalid business");
  const path = "/businesses/" + businessId + "/financial/cash-shift";
  if (command.kind === "open") {
    if (!/^(0|[1-9]\d{0,17})$/.test(command.amountMinor)) throw new Error("Invalid opening amount");
    // Opening receipt has no expected count until a separate authoritative read.
    const r = object(await api.request<unknown>(path, "POST", { amountMinor: command.amountMinor, currency: "TRY" }));
    if (r.businessId !== businessId || r.currency !== "TRY" || r.openingMinor !== command.amountMinor ||
        !resourceId(r.id) || r.closedAt !== null) throw new Error("Opening receipt mismatch");
  } else {
    if (!resourceId(command.shiftId) || !/^(0|[1-9]\d{0,17})$/.test(command.countedMinor) ||
        command.varianceReason.length > 500) throw new Error("Invalid close");
    const r = parseCashShift(await api.request<unknown>(path + "/" + command.shiftId + "/close", "POST", {
      countedMinor: command.countedMinor, varianceReason: command.varianceReason || undefined,
    }), businessId, true);
    if (r.id !== command.shiftId || r.currency !== "TRY" || r.countedClosingMinor !== command.countedMinor)
      throw new Error("Closing receipt mismatch");
  }
}
