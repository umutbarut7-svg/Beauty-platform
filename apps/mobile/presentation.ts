export { todayIso, bookingDateError } from "@beauty-platform/types";
export const statusLabels: Record<string, string> = {
  PENDING: "Onay bekliyor",
  CONFIRMED: "Onaylandı",
  CHECKED_IN: "Müşteri geldi",
  IN_PROGRESS: "İşlem sürüyor",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal edildi",
  NO_SHOW: "Katılım olmadı",
};
export const outcomeLabels: Record<string, string> = {
  SATISFIED: "Memnun",
  UNSATISFIED: "Memnun değil",
  UNSURE: "Kararsız",
};
export function formatPrice(value: string, currency: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "Fiyat bilgisi alınamadı";
  try {
    return new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency,
    }).format(amount);
  } catch {
    return `${value} ${currency}`;
  }
}

export { formatMinorUnits } from "@beauty-platform/types";
