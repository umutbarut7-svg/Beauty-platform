export const categories = [
  "RECOGNIZED_REVENUE",
  "REVENUE_RETURNS",
  "PRODUCT_COST",
  "SERVICE_SUPPLY_COST",
  "STAFF_ACCRUAL",
  "PAYMENT_AND_PLATFORM_FEES",
  "OTHER_OPERATING_EXPENSE",
  "DEPRECIATION_AMORTIZATION",
] as const;

export type ProfitCategory = (typeof categories)[number];

export interface ProfitScope {
  businessId: string;
  currency: string;
  start: Date;
  end: Date;
  basis: "ACCRUAL_EXCLUDING_INDIRECT_TAX";
}

export interface ProfitEntry extends Pick<
  ProfitScope,
  "businessId" | "currency" | "basis"
> {
  category: ProfitCategory;
  sourceKey: string;
  recognizedAt: Date;
  amountMinor: bigint;
  direction: "INCREASE" | "DECREASE";
}

export interface ProfitCoverage extends ProfitScope {
  category: ProfitCategory;
  status: "VERIFIED_COMPLETE" | "PARTIAL" | "UNKNOWN";
  evidenceId?: string;
}

// Internal calculation only. The trusted adapter must prove period coverage,
// accrual recognition and tax exclusion, and assign a canonical source key
// per recognized component. Do not count cash payouts as a second staff
// expense or inventory purchases as a second cost of goods sold.
// A complete zero category needs affirmative evidence; absent data is unknown.
// This is operating profit, not cash flow, taxable income or after-tax profit.
export function calculateOperatingProfit(
  scope: ProfitScope,
  entries: ReadonlyArray<ProfitEntry>,
  coverage: ReadonlyArray<ProfitCoverage>,
) {
  if (
    typeof scope.businessId !== "string" ||
    !scope.businessId.trim() ||
    !/^[A-Z]{3}$/.test(scope.currency) ||
    !Number.isFinite(scope.start.getTime()) ||
    !Number.isFinite(scope.end.getTime()) ||
    scope.start >= scope.end ||
    scope.basis !== "ACCRUAL_EXCLUDING_INDIRECT_TAX"
  )
    throw new RangeError("Invalid operating profit scope");

  const sameScope = (
    item: Pick<ProfitScope, "businessId" | "currency" | "basis">,
  ) =>
    item.businessId === scope.businessId &&
    item.currency === scope.currency &&
    item.basis === scope.basis;
  const coverageByCategory = new Map<
    ProfitCategory,
    ProfitCoverage["status"]
  >();
  for (const item of coverage) {
    if (
      !sameScope(item) ||
      item.start.getTime() !== scope.start.getTime() ||
      item.end.getTime() !== scope.end.getTime() ||
      !categories.includes(item.category) ||
      coverageByCategory.has(item.category) ||
      !["VERIFIED_COMPLETE", "PARTIAL", "UNKNOWN"].includes(item.status) ||
      (item.status === "VERIFIED_COMPLETE" &&
        (typeof item.evidenceId !== "string" || !item.evidenceId.trim()))
    )
      throw new RangeError("Invalid or duplicate cost coverage");
    coverageByCategory.set(item.category, item.status);
  }
  const totals = new Map<ProfitCategory, bigint>(
    categories.map((category) => [category, 0n]),
  );
  const seen = new Set<string>();
  for (const item of entries) {
    if (
      !sameScope(item) ||
      !categories.includes(item.category) ||
      typeof item.sourceKey !== "string" ||
      !item.sourceKey.trim() ||
      seen.has(item.sourceKey) ||
      !Number.isFinite(item.recognizedAt.getTime()) ||
      item.recognizedAt < scope.start ||
      item.recognizedAt >= scope.end ||
      typeof item.amountMinor !== "bigint" ||
      item.amountMinor <= 0n ||
      !["INCREASE", "DECREASE"].includes(item.direction)
    )
      throw new RangeError("Invalid or duplicate profitability entry");
    seen.add(item.sourceKey);
    const signed =
      item.direction === "INCREASE" ? item.amountMinor : -item.amountMinor;
    totals.set(item.category, (totals.get(item.category) ?? 0n) + signed);
  }
  const missingCategories = categories.filter(
    (category) => coverageByCategory.get(category) !== "VERIFIED_COMPLETE",
  );
  const amounts = categories.map((category) => ({
    category,
    recordedMinor: (totals.get(category) ?? 0n).toString(),
    coverage: coverageByCategory.get(category) ?? "UNKNOWN",
  }));
  if (missingCategories.length > 0)
    return {
      status: "INSUFFICIENT_EVIDENCE",
      currency: scope.currency,
      amounts,
      missingCategories,
      operatingProfitMinor: null,
    };
  const revenue =
    (totals.get("RECOGNIZED_REVENUE") ?? 0n) -
    (totals.get("REVENUE_RETURNS") ?? 0n);
  const expenses = categories
    .filter(
      (category) =>
        category !== "RECOGNIZED_REVENUE" && category !== "REVENUE_RETURNS",
    )
    .reduce((sum, category) => sum + (totals.get(category) ?? 0n), 0n);
  return {
    status: "CALCULATED",
    currency: scope.currency,
    amounts,
    missingCategories,
    operatingProfitMinor: (revenue - expenses).toString(),
  };
}
