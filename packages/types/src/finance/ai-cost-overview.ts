import type { MvpApiClient } from "../mvp-client.js";
import { validDay } from "./daily-close.js";
import { currencyCode, object, resourceId } from "./financial-cash.js";

export const states = {
  RESERVED: "Ayrıldı",
  DISPATCHED: "Sonuç bekleniyor",
  UNKNOWN: "Sonucu belirsiz",
};
type State = keyof typeof states;
const count = (value: unknown) => {
  if (typeof value !== "string" || !/^(0|[1-9]\d{0,39})$/.test(value))
    throw new Error("Geçersiz AI maliyet kaydı.");
  return value;
};
export function parseAICostOverview(input: unknown, businessId: string) {
  const data = object(input);
  if (
    data.businessId !== businessId ||
    typeof data.timezone !== "string" ||
    !validDay(data.from) ||
    !validDay(data.through) ||
    typeof data.asOf !== "string" ||
    !Number.isFinite(Date.parse(data.asOf)) ||
    Date.parse(data.through) - Date.parse(data.from) !== 29 * 86400000 ||
    !Array.isArray(data.costs) ||
    !Array.isArray(data.pending)
  ) {
    throw new Error("AI maliyet raporunun kapsamı doğrulanamadı.");
  }
  const costs = data.costs.map((input: unknown) => {
    const row = object(input);
    return {
      currency: currencyCode(row.currency),
      costMicroMinor: count(row.costMicroMinor),
      receiptCount: count(row.receiptCount),
    };
  });
  const pending = data.pending.map((input: unknown) => {
    const row = object(input);
    if (typeof row.state !== "string" || !Object.hasOwn(states, row.state))
      throw new Error("Geçersiz AI işlem durumu.");
    return {
      currency: currencyCode(row.currency),
      state: row.state as State,
      estimatedMicroMinor: count(row.estimatedMicroMinor),
      callCount: count(row.callCount),
    };
  });
  if (
    new Set(costs.map((row) => row.currency)).size !== costs.length ||
    new Set(pending.map((row) => row.currency + ":" + row.state)).size !==
      pending.length
  )
    throw new Error("AI maliyet raporu yinelenen kayıt içeriyor.");
  return {
    from: data.from,
    through: data.through,
    asOf: data.asOf,
    timezone: data.timezone,
    costs,
    pending,
  };
}
export async function readAICostOverview(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
) {
  if (!resourceId(businessId)) throw new Error("Geçersiz işletme.");
  return parseAICostOverview(
    await api.request<unknown>(
      "/businesses/" + businessId + "/financial/ai-cost-overview",
    ),
    businessId,
  );
}
export type Overview = ReturnType<typeof parseAICostOverview>;

export function formatCost(value: string, currency: string) {
  const digits =
    new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const amount = BigInt(count(value));
  const factor = 10n ** BigInt(digits + 6);
  const fraction = String(amount % factor)
    .padStart(digits + 6, "0")
    .replace(/0+$/, "");
  const whole = new Intl.NumberFormat("tr-TR").format(amount / factor);
  return whole + (fraction ? "," + fraction : "") + " " + currency;
}
