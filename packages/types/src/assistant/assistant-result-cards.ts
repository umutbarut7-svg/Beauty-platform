import type { BusinessAssistantDestination } from "./business-operations-result.js";

// Explicit allowlist for business intelligence result cards. Unknown payloads fail closed.
export type BusinessResultCard = {
  kind: "insight" | "opportunity" | "recommendation";
  category: string;
  confidence: number;
  observedAt: string;
};
export function businessResultCards(value: unknown): BusinessResultCard[] {
  if (!Array.isArray(value)) return [];
  const cards: BusinessResultCard[] = [];
  for (const item of value.slice(0, 50)) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    const keys = [
      "insightType",
      "opportunityType",
      "recommendationType",
    ] as const;
    const present = keys.filter((key) => typeof row[key] === "string");
    if (present.length !== 1) continue;
    const key = present[0]!;
    const category = row[key] as string;
    if (!/^[A-Z][A-Z0-9_]{0,79}$/.test(category)) continue;
    const raw = row.confidence;
    if (
      typeof raw !== "number" &&
      (typeof raw !== "string" || !/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/.test(raw))
    )
      continue;
    const confidence = Number(raw);
    if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)
      continue;
    if (
      typeof row.observedAt !== "string" ||
      !Number.isFinite(Date.parse(row.observedAt))
    )
      continue;
    cards.push({
      kind:
        key === "insightType"
          ? "insight"
          : key === "opportunityType"
            ? "opportunity"
            : "recommendation",
      category,
      confidence,
      observedAt: row.observedAt,
    });
  }
  return cards;
}
// No raw evidence, tenant identifiers, impact ranges or constraints are displayed.
// Confidence is not a probability of business success.

const businessGuidance = {
  insight: {
    BOOKING_DEMAND_INCREASING: {
      title: "Randevu talebi artıyor",
      destination: "appointments",
      guidance:
        "Yoğun saatlerdeki ekip planını ve hizmet kapasitesini inceleyin.",
    },
  },
  opportunity: {
    UNUSED_CAPACITY: {
      title: "Değerlendirilebilecek boş kapasite",
      destination: "appointments",
      guidance:
        "Boş saatleri ve bu saatlerde sunabileceğiniz hizmetleri inceleyin.",
    },
    REPEAT_CUSTOMER_OPPORTUNITY: {
      title: "Tekrar randevu fırsatı",
      destination: "customers",
      guidance:
        "Tamamlanan hizmetlerin ardından müşterilerin tekrar randevu almasını kolaylaştırın.",
    },
  },
  recommendation: {
    FILL_UNUSED_CAPACITY: {
      title: "Boş saatleri değerlendirin",
      destination: "appointments",
      guidance:
        "Bir zaman aralığı ve hizmet seçin. Kampanya oluşturmadan önce kapasiteyi ve maliyeti kontrol edin.",
    },
    REDUCE_NO_SHOWS: {
      title: "İptal oranını inceleyin",
      destination: "appointments",
      guidance:
        "İptallerin yoğunlaştığı saatleri ve mevcut randevu hatırlatmalarını gözden geçirin.",
    },
    IMPROVE_REPEAT_BOOKINGS: {
      title: "Tekrar rezervasyonu kolaylaştırın",
      destination: "customers",
      guidance:
        "Yeniden rezervasyon adımlarını ve geri dönen müşteri oranını inceleyin.",
    },
  },
} as const satisfies Record<
  BusinessResultCard["kind"],
  Record<
    string,
    {
      title: string;
      guidance: string;
      destination: BusinessAssistantDestination;
    }
  >
>;

export function businessGuidanceCards(
  value: unknown,
  kind: BusinessResultCard["kind"],
) {
  const allowed: Readonly<
    Record<
      string,
      {
        title: string;
        guidance: string;
        destination: BusinessAssistantDestination;
      }
    >
  > = businessGuidance[kind];
  return businessResultCards(value).flatMap((card) => {
    if (card.kind !== kind || !Object.hasOwn(allowed, card.category)) return [];
    const guidance = allowed[card.category];
    return guidance ? [{ ...guidance, observedAt: card.observedAt }] : [];
  });
}
