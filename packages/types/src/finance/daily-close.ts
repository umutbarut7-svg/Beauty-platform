import type { MvpApiClient } from "../mvp-client.js";
import {
  object,
  minor,
  resourceId,
  currencyCode,
  parseCashShift,
} from "./financial-cash.js";
export const TENDERS = ["CASH", "POS", "BANK_TRANSFER", null] as const;
export function validDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value))
    return false;
  const at = new Date(value + "T00:00:00.000Z");
  return (
    Number.isFinite(at.getTime()) && at.toISOString().slice(0, 10) === value
  );
}
export function previousCalendarDay(day: string) {
  if (!validDay(day)) throw new Error("Invalid calendar day");
  const value = new Date(day + "T00:00:00.000Z");
  value.setUTCDate(value.getUTCDate() - 1);
  const previous = value.toISOString().slice(0, 10);
  if (!validDay(previous)) throw new Error("Invalid previous calendar day");
  return previous;
}
function name(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || value.length > 500)
    throw new Error("Invalid staff name");
  return value;
}
function sum(values: string[]) {
  return values.reduce((n, value) => n + BigInt(value), 0n);
}
export function parseDailyClose(
  input: unknown,
  businessId: string,
  requestedDay?: string,
) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    !validDay(r.day) ||
    (requestedDay && r.day !== requestedDay) ||
    typeof r.timezone !== "string" ||
    !r.timezone ||
    r.timezone.length > 100 ||
    !Array.isArray(r.totals) ||
    r.totals.length > 100 ||
    !Array.isArray(r.shifts)
  )
    throw new Error("Invalid closing report scope");
  // Older API revisions did not include the completed-day boundary.
  // Validate it without deriving "today" from the device clock.
  const completedThrough = r.completedThrough;
  if (
    completedThrough !== undefined &&
    (!validDay(completedThrough) ||
      (r.day > completedThrough &&
        previousCalendarDay(r.day) !== completedThrough))
  )
    throw new Error("Invalid completed business day");
  const currencies = new Set<string>();
  const totals = r.totals.map((input: unknown) => {
    const row = object(input),
      currency = currencyCode(row.currency);
    if (
      currencies.has(currency) ||
      !Array.isArray(row.tenders) ||
      row.tenders.length !== 4 ||
      !Array.isArray(row.staff)
    )
      throw new Error("Invalid closing report totals");
    currencies.add(currency);
    const collectedMinor = minor(row.collectedMinor),
      refundedMinor = minor(row.refundedMinor);
    const commissionMinor = minor(row.commissionMinor),
      platformFeeMinor = minor(row.platformFeeMinor);
    const netMinor = minor(row.netMinor, true),
      discountMinor = minor(row.discountMinor);
    if (
      BigInt(netMinor) !==
      BigInt(collectedMinor) -
        BigInt(refundedMinor) -
        BigInt(commissionMinor) -
        BigInt(platformFeeMinor)
    )
      throw new Error("Invalid closing net");
    const methods = new Set<unknown>();
    const tenders = row.tenders.map((value: unknown) => {
      const t = object(value);
      if (
        !TENDERS.some((method) => method === t.method) ||
        methods.has(t.method)
      )
        throw new Error("Invalid tender breakdown");
      methods.add(t.method);
      return {
        method: t.method as (typeof TENDERS)[number],
        collectedMinor: minor(t.collectedMinor),
        refundedMinor: minor(t.refundedMinor),
      };
    });
    if (
      sum(tenders.map((t) => t.collectedMinor)) !== BigInt(collectedMinor) ||
      sum(tenders.map((t) => t.refundedMinor)) !== BigInt(refundedMinor)
    )
      throw new Error("Tender totals do not reconcile");
    const actors = new Set<unknown>();
    const staff = row.staff.map((value: unknown) => {
      const s = object(value);
      if (
        !(s.actorId === null || resourceId(s.actorId)) ||
        actors.has(s.actorId) ||
        typeof s.ticketCount !== "number" ||
        !Number.isSafeInteger(s.ticketCount) ||
        s.ticketCount < 0
      )
        throw new Error("Invalid actor totals");
      actors.add(s.actorId);
      return {
        actorId: s.actorId,
        name: name(s.name),
        ticketCount: s.ticketCount,
        collectedMinor: minor(s.collectedMinor),
        refundedMinor: minor(s.refundedMinor),
        cashInMinor: minor(s.cashInMinor),
        cashOutMinor: minor(s.cashOutMinor),
      };
    });
    if (
      sum(staff.map((s) => s.collectedMinor)) !== BigInt(collectedMinor) ||
      sum(staff.map((s) => s.refundedMinor)) !== BigInt(refundedMinor)
    )
      throw new Error("Actor totals do not reconcile");
    const p = row.personnel === null ? null : object(row.personnel);
    if (p && (p.currency !== currency || p.staffId !== null))
      throw new Error("Invalid personnel scope");
    const personnel = p
      ? {
          accruedMinor: minor(p.accruedMinor),
          paidMinor: minor(p.paidMinor),
          unpaidMinor: minor(p.unpaidMinor),
          productMinor: minor(p.productMinor),
        }
      : null;
    return {
      currency,
      collectedMinor,
      refundedMinor,
      commissionMinor,
      platformFeeMinor,
      discountMinor,
      operatingExpenseMinor:
        row.operatingExpenseMinor === undefined
          ? null
          : minor(row.operatingExpenseMinor, true),
      netMinor,
      tenders,
      staff,
      personnel,
    };
  });
  const shiftIds = new Set<string>();
  const shifts = r.shifts.map((value: unknown) => {
    const s = object(value);
    if (!resourceId(s.id) || s.businessId !== businessId || shiftIds.has(s.id))
      throw new Error("Invalid closing shift");
    shiftIds.add(s.id);
    const currency = currencyCode(s.currency);
    if (s.carriedIn !== undefined && typeof s.carriedIn !== "boolean")
      throw new Error("Invalid cash shift carryover");
    const carriedIn = s.carriedIn === true;
    const openedByName = name(s.openedByName),
      closedByName = name(s.closedByName);
    if (s.closedAt === null) {
      if (
        s.countedClosingMinor !== null ||
        s.closingVarianceMinor !== null ||
        s.expectedClosingMinor !== null ||
        typeof s.openedAt !== "string" ||
        !Number.isFinite(Date.parse(s.openedAt))
      )
        throw new Error("Invalid open shift");
      return {
        id: s.id,
        currency,
        openedAt: s.openedAt,
        closed: false as const,
        carriedIn,
        openingMinor: minor(s.openingMinor),
        expectedClosingMinor: null,
        countedClosingMinor: null,
        closingVarianceMinor: null,
        openedByName,
        closedByName,
      };
    }
    return {
      ...parseCashShift(s, businessId, true),
      closed: true as const,
      carriedIn,
      openedByName,
      closedByName,
    };
  });
  return {
    day: r.day,
    timezone: r.timezone,
    completedThrough: completedThrough as string | undefined,
    totals,
    shifts,
  };
}
export type DailyReport = ReturnType<typeof parseDailyClose>;
// Presentation order for the validated ledger; never derive or merge currencies.
export function dailyTenderBreakdown(row: DailyReport["totals"][number]) {
  return TENDERS.flatMap((method) => {
    const tender = row.tenders.find((item) => item.method === method);
    if (!tender) return [];
    if (
      method === null &&
      BigInt(tender.collectedMinor) === 0n &&
      BigInt(tender.refundedMinor) === 0n
    )
      return [];
    return [tender];
  });
}
export async function readDailyClose(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  day?: string,
) {
  if (!resourceId(businessId) || (day !== undefined && !validDay(day)))
    throw new Error("Geçerli bir tarih girin (YYYY-AA-GG).");
  const path = "/businesses/" + businessId + "/financial/daily-close";
  return parseDailyClose(
    await api.request<unknown>(path + (day ? "?day=" + day : "")),
    businessId,
    day,
  );
}
