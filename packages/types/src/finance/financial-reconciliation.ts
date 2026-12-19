import type { MvpApiClient } from "../mvp-client.js";
import {
  object,
  minor,
  currencyCode,
  resourceId,
  tryMinor,
} from "./financial-cash.js";
import { validDay } from "./daily-close.js";
type Api = Pick<MvpApiClient, "request">;
const path = (id: string) => {
  if (!resourceId(id)) throw new Error("Invalid financial scope");
  return "/businesses/" + id + "/financial/";
};
export function parseRevenueSummary(input: unknown, businessId: string) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    r.days !== 30 ||
    !validDay(r.start) ||
    !validDay(r.endExclusive) ||
    Date.parse(r.endExclusive) - Date.parse(r.start) !== 30 * 86400000 ||
    r.coverage !== "RECORDED_LEDGER_ONLY" ||
    typeof r.fullHistoryPossible !== "boolean" ||
    typeof r.timezone !== "string" ||
    !r.timezone ||
    !Array.isArray(r.totals) ||
    r.totals.length > 100 ||
    r.status !== (r.totals.length ? "AVAILABLE" : "INSUFFICIENT_DATA")
  )
    throw new Error("Invalid revenue summary");
  const seen = new Set<string>();
  const totals = r.totals.map((v: unknown) => {
    const row = object(v),
      currency = currencyCode(row.currency);
    if (seen.has(currency)) throw new Error("Duplicate currency");
    seen.add(currency);
    const grossRevenueMinor = minor(row.grossRevenueMinor),
      refundsMinor = minor(row.refundsMinor),
      commissionMinor = minor(row.commissionMinor),
      platformFeeMinor = minor(row.platformFeeMinor),
      netRevenueMinor = minor(row.netRevenueMinor, true),
      count = minor(row.count);
    if (
      BigInt(count) <= 0n ||
      BigInt(netRevenueMinor) !==
        BigInt(grossRevenueMinor) -
          BigInt(refundsMinor) -
          BigInt(commissionMinor) -
          BigInt(platformFeeMinor)
    )
      throw new Error("Invalid revenue arithmetic");
    return {
      currency,
      grossRevenueMinor,
      refundsMinor,
      commissionMinor,
      platformFeeMinor,
      netRevenueMinor,
      count,
    };
  });
  return {
    start: r.start,
    endExclusive: r.endExclusive,
    timezone: r.timezone,
    fullHistoryPossible: r.fullHistoryPossible,
    totals,
  };
}
export type RevenueSummary = ReturnType<typeof parseRevenueSummary>;
export async function readRevenueSummary(api: Api, businessId: string) {
  return parseRevenueSummary(
    await api.request<unknown>(path(businessId) + "revenue-summary"),
    businessId,
  );
}
export type ComparisonInput = {
  day: string;
  currency: "TRY";
  method: "POS" | "BANK_TRANSFER";
  collectedMinor: string;
  refundedMinor: string;
  coverage: "COMPLETE" | "PARTIAL" | "UNKNOWN";
  basis: "GROSS_TRANSACTIONS" | "NET_SETTLEMENT" | "UNKNOWN";
  evidenceId: string;
};
export type ManualTenderForm = Omit<
  ComparisonInput,
  "currency" | "collectedMinor" | "refundedMinor"
> & { collected: string; refunded: string };

// A known boundary is a UX guard only; the server still checks the business
// timezone and that the selected day has ended. No device-clock inference.
export function canCompareManualTenderDay(
  day: string,
  completedThrough?: string,
) {
  return (
    validDay(day.trim()) &&
    (completedThrough === undefined ||
      (validDay(completedThrough) && day.trim() <= completedThrough))
  );
}
export function emptyManualTenderForm(
  day = "",
  method: ManualTenderForm["method"] = "POS",
): ManualTenderForm {
  return {
    day,
    method,
    coverage: "UNKNOWN",
    basis: "UNKNOWN",
    evidenceId: "",
    collected: "",
    refunded: "",
  };
}
// Statement observations belong to exactly one day and tender method.
// Never carry previously entered totals or coverage into another scope.
export function changeManualTenderForm<K extends keyof ManualTenderForm>(
  form: ManualTenderForm,
  key: K,
  value: ManualTenderForm[K],
): ManualTenderForm {
  if (form[key] === value) return form;
  const next = { ...form, [key]: value };
  return key === "day" || key === "method"
    ? emptyManualTenderForm(next.day, next.method)
    : next;
}

// Both app surfaces build the same unverified, read-only comparison input.
// Require explicitly entered gross/refund totals (including an explicit zero).
export function prepareManualTenderComparison(
  form: ManualTenderForm,
  completedThrough?: string,
): ComparisonInput {
  if (!canCompareManualTenderDay(form.day, completedThrough))
    throw new Error("Tamamlanmış bir işletme günü seçin.");
  return {
    day: form.day.trim(),
    currency: "TRY",
    method: form.method,
    coverage: form.coverage,
    basis: form.basis,
    evidenceId: form.evidenceId.trim(),
    collectedMinor: tryMinor(form.collected),
    refundedMinor: tryMinor(form.refunded),
  };
}

export function parseComparison(
  input: unknown,
  businessId: string,
  expected: ComparisonInput,
) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    r.currency !== expected.currency ||
    r.day !== expected.day ||
    r.method !== expected.method ||
    r.evidence !== "OPERATOR_ENTERED_UNVERIFIED" ||
    typeof r.timezone !== "string" ||
    r.observedCollectedMinor !== expected.collectedMinor ||
    r.observedRefundedMinor !== expected.refundedMinor
  )
    throw new Error("Invalid comparison scope");
  const ledgerCollectedMinor = minor(r.ledgerCollectedMinor),
    ledgerRefundedMinor = minor(r.ledgerRefundedMinor);
  const unknownTenderCount = minor(r.unknownTenderCount);
  const eligible =
    expected.coverage === "COMPLETE" && expected.basis === "GROSS_TRANSACTIONS";
  const collectionVarianceMinor = eligible
    ? minor(r.collectionVarianceMinor, true)
    : null;
  const refundVarianceMinor = eligible
    ? minor(r.refundVarianceMinor, true)
    : null;
  const collectedDifference =
    BigInt(expected.collectedMinor) - BigInt(ledgerCollectedMinor);
  const refundedDifference =
    BigInt(expected.refundedMinor) - BigInt(ledgerRefundedMinor);
  const status = !eligible
    ? "INSUFFICIENT_EVIDENCE"
    : collectedDifference === 0n &&
        refundedDifference === 0n &&
        BigInt(unknownTenderCount) === 0n
      ? "MANUAL_TOTALS_EQUAL"
      : "REVIEW_REQUIRED";
  if (
    r.status !== status ||
    (eligible
      ? BigInt(collectionVarianceMinor!) !== collectedDifference ||
        BigInt(refundVarianceMinor!) !== refundedDifference
      : r.collectionVarianceMinor !== null || r.refundVarianceMinor !== null)
  )
    throw new Error("Invalid comparison arithmetic");
  return {
    status,
    day: expected.day,
    method: expected.method,
    timezone: r.timezone,
    ledgerCollectedMinor,
    ledgerRefundedMinor,
    unknownTenderCount,
    collectionVarianceMinor,
    refundVarianceMinor,
    observedCollectedMinor: expected.collectedMinor,
    observedRefundedMinor: expected.refundedMinor,
  };
}
export type Comparison = ReturnType<typeof parseComparison>;
export async function compareTender(
  api: Api,
  businessId: string,
  input: ComparisonInput,
) {
  if (
    !validDay(input.day) ||
    input.currency !== "TRY" ||
    !["POS", "BANK_TRANSFER"].includes(input.method) ||
    !["COMPLETE", "PARTIAL", "UNKNOWN"].includes(input.coverage) ||
    !["GROSS_TRANSACTIONS", "NET_SETTLEMENT", "UNKNOWN"].includes(
      input.basis,
    ) ||
    !/^(0|[1-9]\d{0,17})$/.test(input.collectedMinor) ||
    !/^(0|[1-9]\d{0,17})$/.test(input.refundedMinor) ||
    !input.evidenceId.trim() ||
    input.evidenceId.length > 128
  )
    throw new Error("Ekstre bilgilerini kontrol edin.");
  return parseComparison(
    await api.request<unknown>(
      path(businessId) + "external-tender-comparison",
      "POST",
      input,
    ),
    businessId,
    input,
  );
}
