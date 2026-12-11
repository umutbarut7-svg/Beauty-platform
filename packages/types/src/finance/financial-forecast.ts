import type { MvpApiClient } from "../mvp-client.js";
export const FORECAST_HORIZONS = [7, 30, 60, 90] as const;
export type ForecastHorizon = (typeof FORECAST_HORIZONS)[number];
type Available = {
  currency: string;
  status: "AVAILABLE";
  grossRevenueMinor: string;
  refundsMinor: string;
  feesMinor: string;
  netRevenueMinor: string;
  operatingExpenseProjection?: {
    expenseMinor: string;
    netAfterExpenseMinor: string;
  } | null;
};
type Insufficient = { currency: string; status: "INSUFFICIENT_DATA" };
export type Forecast = {
  horizonDays: ForecastHorizon;
  historyStart: string;
  historyEndExclusive: string;
  fullHistoryPossible: boolean;
  forecasts: (Available | Insufficient)[];
};
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("Invalid forecast");
  return v as Record<string, unknown>;
};
function minor(v: unknown, signed = false): string {
  if (
    typeof v !== "string" ||
    v.length > 40 ||
    !(signed ? /^-?\d+$/ : /^\d+$/).test(v)
  )
    throw new Error("Invalid forecast amount");
  return v;
}
export function parseForecast(
  value: unknown,
  businessId: string,
  horizon: ForecastHorizon,
): Forecast {
  const r = record(value);
  if (
    r.businessId !== businessId ||
    r.horizonDays !== horizon ||
    r.method !== "HISTORICAL_DAILY_AVERAGE_LOCAL" ||
    r.coverage !== "NOT_VERIFIED" ||
    r.historyDays !== 60 ||
    typeof r.fullHistoryPossible !== "boolean" ||
    typeof r.historyStart !== "string" ||
    typeof r.historyEndExclusive !== "string" ||
    !Number.isFinite(Date.parse(r.historyStart)) ||
    !Number.isFinite(Date.parse(r.historyEndExclusive)) ||
    Date.parse(r.historyStart) >= Date.parse(r.historyEndExclusive) ||
    !Array.isArray(r.forecasts) ||
    r.forecasts.length > 100
  )
    throw new Error("Invalid forecast");
  const seen = new Set<string>();
  const forecasts = r.forecasts.map(
    (raw: unknown): Available | Insufficient => {
      const item = record(raw);
      if (
        typeof item.currency !== "string" ||
        !/^[A-Z]{3}$/.test(item.currency) ||
        seen.has(item.currency)
      )
        throw new Error("Invalid forecast currency");
      seen.add(item.currency);
      if (
        item.status === "INSUFFICIENT_DATA" &&
        Number.isInteger(item.observedWindows) &&
        Number(item.observedWindows) >= 0 &&
        Number(item.observedWindows) < 2
      )
        return { currency: item.currency, status: item.status };
      if (
        item.status !== "AVAILABLE" ||
        item.observedWindows !== 2 ||
        !r.fullHistoryPossible
      )
        throw new Error("Invalid forecast evidence");
      const netRevenueMinor = minor(item.netRevenueMinor, true);
      const rawExpense = item.operatingExpenseProjection;
      let operatingExpenseProjection;
      if (rawExpense === null) {
        operatingExpenseProjection = null;
      } else if (rawExpense !== undefined) {
        const expense = record(rawExpense);
        const expenseMinor = minor(expense.expenseMinor, true);
        const netAfterExpenseMinor = minor(expense.netAfterExpenseMinor, true);
        if (
          BigInt(netRevenueMinor) - BigInt(expenseMinor) !==
          BigInt(netAfterExpenseMinor)
        )
          throw new Error("Inconsistent operating expense projection");
        operatingExpenseProjection = { expenseMinor, netAfterExpenseMinor };
      }
      return {
        currency: item.currency,
        status: item.status,
        grossRevenueMinor: minor(item.grossRevenueMinor),
        refundsMinor: minor(item.refundsMinor),
        feesMinor: minor(item.feesMinor),
        netRevenueMinor,
        ...(operatingExpenseProjection !== undefined
          ? { operatingExpenseProjection }
          : {}),
      };
    },
  );
  if (
    r.status !==
    (forecasts.some((row) => row.status === "AVAILABLE")
      ? "AVAILABLE"
      : "INSUFFICIENT_DATA")
  )
    throw new Error("Invalid forecast status");
  return {
    horizonDays: horizon,
    historyStart: r.historyStart,
    historyEndExclusive: r.historyEndExclusive,
    fullHistoryPossible: r.fullHistoryPossible,
    forecasts,
  };
}
export async function readForecast(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  horizon: ForecastHorizon,
) {
  if (
    !/^[A-Za-z0-9_-]{1,64}$/.test(businessId) ||
    !FORECAST_HORIZONS.includes(horizon)
  )
    throw new Error("Invalid forecast scope");
  return parseForecast(
    await api.request<unknown>(
      "/businesses/" +
        businessId +
        "/financial/ledger-forecast?horizonDays=" +
        horizon,
    ),
    businessId,
    horizon,
  );
}
