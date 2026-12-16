import type { MvpApiClient } from "./mvp-client.js";
import { days } from "./business-schedule.js";
import { object, resourceId } from "./finance/financial-cash.js";

type Api = Pick<MvpApiClient, "request">;
export const labels = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
] as const;
type Day = (typeof days)[number];
type Hours = {
  dayOfWeek: Day;
  isOpen: boolean;
  openTime: string;
  closeTime: string;
};
export type Week = {
  businessId: string;
  expectedIds: string[];
  hours: Hours[];
  original: string;
};
const clock = /^([01]\d|2[0-3]):[0-5]\d$/;
const valid = (h: Hours) =>
  clock.test(h.openTime) && clock.test(h.closeTime) && h.openTime < h.closeTime;
const payload = (hours: Hours[]) =>
  hours.map((h) => (h.isOpen ? h : { dayOfWeek: h.dayOfWeek, isOpen: false }));
function endpoint(id: string) {
  if (!resourceId(id)) throw new Error("İşletme seçin.");
  return "/businesses/" + id + "/working-hours";
}
function parse(raw: unknown, businessId: string): Week {
  if (!Array.isArray(raw) || raw.length > 7)
    throw new Error("Hafta doğrulanamadı.");
  const expectedIds: string[] = [];
  const hours: Hours[] = days.map((dayOfWeek) => ({
    dayOfWeek,
    isOpen: false,
    openTime: "",
    closeTime: "",
  }));
  const seen = new Set<number>();
  for (const value of raw) {
    const r = object(value),
      i = hours.findIndex((h) => h.dayOfWeek === r.dayOfWeek);
    if (
      i < 0 ||
      seen.has(i) ||
      r.businessId !== businessId ||
      r.branchId !== null ||
      !resourceId(r.id) ||
      expectedIds.includes(r.id) ||
      typeof r.isOpen !== "boolean"
    )
      throw new Error("İşletme saatleri eşleşmedi.");
    seen.add(i);
    expectedIds.push(r.id);
    if (r.isOpen) {
      if (typeof r.openTime !== "string" || typeof r.closeTime !== "string")
        throw new Error("Saat bilgisi eksik.");
      const h = {
        dayOfWeek: hours[i]!.dayOfWeek,
        isOpen: true,
        openTime: r.openTime,
        closeTime: r.closeTime,
      };
      if (!valid(h)) throw new Error("İşletme saatlerini kontrol edin.");
      hours[i] = h;
    }
  }
  return {
    businessId,
    expectedIds,
    hours,
    original: JSON.stringify(payload(hours)),
  };
}
export async function read(api: Api, id: string) {
  return parse(await api.request(endpoint(id)), id);
}
export function edit(
  week: Week,
  index: number,
  patch: Partial<Omit<Hours, "dayOfWeek">>,
) {
  return {
    ...week,
    hours: week.hours.map((h, i) => (i === index ? { ...h, ...patch } : h)),
  };
}
export function applyToOpen(week: Week, index: number) {
  const from = week.hours[index];
  if (!from?.isOpen || !valid(from))
    throw new Error("Açılış ve kapanışı kontrol edin.");
  return {
    ...week,
    hours: week.hours.map((h) =>
      h.isOpen
        ? { ...h, openTime: from.openTime, closeTime: from.closeTime }
        : h,
    ),
  };
}
export function issue(w: Week) {
  const i = w.hours.findIndex((h) => h.isOpen && !valid(h));
  if (i >= 0)
    return (
      labels[i] +
      " için saatleri 09:00 biçiminde girin. Kapanış açılıştan sonra olmalı."
    );
  if (w.original === JSON.stringify(payload(w.hours))) return "Değişiklik yok.";
  return "";
}
export async function save(api: Api, id: string, w: Week) {
  if (
    id !== w.businessId ||
    issue(w) ||
    w.hours.length !== 7 ||
    w.hours.some((h, i) => h.dayOfWeek !== days[i])
  )
    throw new Error("Haftayı yeniden kontrol edin.");
  const hours = payload(w.hours);
  const next = parse(
    await api.request(endpoint(id), "PUT", {
      expectedIds: w.expectedIds,
      hours,
    }),
    id,
  );
  if (next.expectedIds.length !== 7 || next.original !== JSON.stringify(hours))
    throw new Error("Kayıt doğrulanamadı. Haftayı yenileyin.");
  return next;
}
