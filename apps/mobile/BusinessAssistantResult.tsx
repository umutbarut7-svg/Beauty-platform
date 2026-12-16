import { Pressable, View } from "react-native";
import { AppText as Text } from "./ui";
import {
  businessGuidanceCards,
  businessOperationsResult,
  businessAssistantDestinationLabels,
  type BusinessAssistantDestination,
  marketplaceObservationView,
} from "@beauty-platform/types";

type Kind =
  | "inventory.low_stock"
  | "financial.forecast_summary"
  | "financial.daily_close_status"
  | "growth.completed_booking_summary"
  | "business_intelligence.insights"
  | "business_intelligence.opportunities"
  | "business_intelligence.recommendations"
  | "marketplace.demand"
  | "marketplace.capacity";
type Props = {
  kind: Kind;
  result: unknown;
  onOpen: (destination: BusinessAssistantDestination) => void;
  busy: boolean;
};
const headings = {
  "business_intelligence.insights": "İşletme analizleri",
  "business_intelligence.opportunities": "Müşteri kazanım fırsatları",
  "business_intelligence.recommendations": "Büyüme önerileri",
  "marketplace.demand": "Hizmet talebi gözlemleri",
  "marketplace.capacity": "Kapasite gözlemleri",
} as const;
export { marketplaceObservationView };
// Parent supplies actual tool identity and authorized business-scoped response.
// Observations are historical, not live booking availability or verified conversions.
export function BusinessAssistantResult({ kind, result, onOpen, busy }: Props) {
  if (
    kind === "inventory.low_stock" ||
    kind === "financial.forecast_summary" ||
    kind === "financial.daily_close_status" ||
    kind === "growth.completed_booking_summary"
  ) {
    const overview = businessOperationsResult(kind, result);
    if (!overview) return <Text>İşletme kayıtları doğrulanamadı.</Text>;
    return (
      <View style={{ gap: 8 }}>
        <Text>{overview.title}</Text>
        {!overview.rows.length && <Text>{overview.empty}</Text>}
        {overview.rows.map((row, index) => (
          <Text key={index}>{row}</Text>
        ))}
        {overview.detail && <Text>{overview.detail}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onOpen(overview.destination)}
        >
          <Text>
            {businessAssistantDestinationLabels[overview.destination]}
          </Text>
        </Pressable>
        {kind === "financial.forecast_summary" && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onOpen("contribution")}
          >
            <Text>{businessAssistantDestinationLabels.contribution}</Text>
          </Pressable>
        )}
      </View>
    );
  }
  if (kind === "marketplace.demand" || kind === "marketplace.capacity") {
    const rows = marketplaceObservationView(result, kind);
    return (
      <View style={{ gap: 8 }}>
        <Text>{headings[kind]}</Text>
        {!rows.length && <Text>Gösterilebilir gözlem bulunamadı.</Text>}
        {rows.map((row, index) => (
          <Text key={index}>
            {new Date(row.observedAt).toLocaleString("tr-TR")} ·{" "}
            {row.slots === undefined
              ? "Talep sinyali kaydı"
              : `Gözlemdeki boş kapasite: ${row.slots}`}
          </Text>
        ))}
        <Text>
          Geçmiş gözlemler farklı dönemleri kapsayabilir; toplanmaz. Güncel
          müsaitlik veya doğrulanmış müşteri talebi değildir.
        </Text>
        {kind === "marketplace.capacity" &&
          rows.some((row) => (row.slots ?? 0) > 0) && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onOpen("appointments")}
            >
              <Text>Güncel randevuları aç</Text>
            </Pressable>
          )}
      </View>
    );
  }
  const expected =
    kind === "business_intelligence.insights"
      ? "insight"
      : kind === "business_intelligence.opportunities"
        ? "opportunity"
        : "recommendation";
  const cards = businessGuidanceCards(result, expected);
  return (
    <View style={{ gap: 8 }}>
      <Text>{headings[kind]}</Text>
      {!cards.length && <Text>Gösterilebilir analiz kaydı bulunamadı.</Text>}
      {cards.map((card, index) => (
        <View key={index} style={{ gap: 4 }}>
          <Text>{card.title}</Text>
          <Text>{card.guidance}</Text>
          <Text>{new Date(card.observedAt).toLocaleDateString("tr-TR")}</Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => onOpen(card.destination)}
          >
            <Text>{businessAssistantDestinationLabels[card.destination]}</Text>
          </Pressable>
        </View>
      ))}
      <Text>
        Öneriler geçmiş işletme verisine dayanır. Karar vermeden önce güncel
        kasa ve randevu kayıtlarını kontrol edin.
      </Text>
    </View>
  );
}
