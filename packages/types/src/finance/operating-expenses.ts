import type { MvpApiClient } from "../mvp-client.js";
import { validDay } from "./daily-close.js";
import { minor, object, resourceId, tryMinor } from "./financial-cash.js";

export const categories = {
  RENT: "Kira",
  UTILITIES: "Faturalar",
  SUPPLIES: "Sarf malzemeleri",
  SERVICES: "Dış hizmetler",
  OTHER: "Diğer",
};
export type Category = keyof typeof categories;

export function expenseAmount(input: string) {
  const value = tryMinor(input, true);
  if (value.length > 14) throw new Error("Gider tutarı sınırı aşıldı.");
  return value;
}

export function expenseRoute(businessId: string) {
  if (!resourceId(businessId)) throw new Error("Geçersiz işletme.");
  return "/businesses/" + businessId + "/financial/operating-expenses";
}

function reference(value: unknown) {
  if (!resourceId(value)) throw new Error("Geçersiz gider kaydı.");
  return value;
}

export async function readExpenses(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  day: string,
  after?: string,
) {
  if (!validDay(day)) throw new Error("Geçerli bir işletme günü seçin.");
  const query = new URLSearchParams({ day });
  if (after) query.set("after", reference(after));
  const data = object(
    await api.request<unknown>(expenseRoute(businessId) + "?" + query),
  );
  if (
    data.businessId !== businessId ||
    data.day !== day ||
    !Array.isArray(data.records) ||
    data.records.length > 100
  )
    throw new Error(
      "Gider kayıtları seçilen işletme veya tarih ile eşleşmiyor.",
    );
  const records = data.records.map((record: unknown) => {
    const row = object(record);
    if (
      row.businessId !== businessId ||
      row.day !== day ||
      row.currency !== "TRY" ||
      typeof row.category !== "string" ||
      !Object.hasOwn(categories, row.category) ||
      typeof row.memo !== "string" ||
      typeof row.reversed !== "boolean"
    )
      throw new Error("Geçersiz gider kaydı.");
    return {
      id: reference(row.id),
      category: row.category as Category,
      amountMinor: minor(row.amountMinor),
      memo: row.memo,
      reversed: row.reversed,
      reversalOfId:
        row.reversalOfId === null ? null : reference(row.reversalOfId),
    };
  });
  const nextCursor =
    data.nextCursor === null ? null : reference(data.nextCursor);
  if (
    new Set(records.map((row) => row.id)).size !== records.length ||
    (nextCursor !== null &&
      (nextCursor === after || nextCursor !== records.at(-1)?.id))
  ) {
    throw new Error("Geçersiz gider sayfası.");
  }
  return { day, records, nextCursor };
}
export type Page = Awaited<ReturnType<typeof readExpenses>>;
export type Expense = Page["records"][number];

export function appendExpenses(
  prior: Page | null,
  next: Page,
  after: string,
): Page {
  if (!prior || prior.day !== next.day || prior.nextCursor !== after)
    throw new Error("Gider dönemi değişti.");
  const seen = new Set(prior.records.map((row) => row.id));
  if (next.records.some((row) => seen.has(row.id)))
    throw new Error("Gider listesi değişti. Yenileyin.");
  return { ...next, records: [...prior.records, ...next.records] };
}
// Reversals are booked on their own business day, even for earlier expenses.
export function netExpenses(page: Page) {
  if (page.nextCursor) return null;
  return page.records
    .reduce(
      (sum, row) =>
        sum + (row.reversalOfId ? -1n : 1n) * BigInt(row.amountMinor),
      0n,
    )
    .toString();
}
