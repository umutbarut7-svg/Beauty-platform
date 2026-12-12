import { View } from "react-native";
import { AppText as Text } from "./ui";
import {
  businessGuidanceCards,
  marketplaceObservationView,
} from "@beauty-platform/types";

type Kind =
  | "business_intelligence.insights"
  | "business_intelligence.opportunities"
  | "business_intelligence.recommendations"
  | "marketplace.demand"
  | "marketplace.capacity";
type Props = {
  kind: Kind;
  result: unknown;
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
export function BusinessAssistantResult({ kind, result }: Props) {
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
        </View>
      ))}
      <Text>
        Öneriler geçmiş işletme verisine dayanır. Karar vermeden önce güncel
        kasa ve randevu kayıtlarını kontrol edin.
      </Text>
    </View>
  );
}
