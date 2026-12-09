import { View } from "react-native";
import { AppText as Text } from "./ui";
import { businessResultCards } from "./assistant-result-cards";

type Kind =
  | "business_intelligence.insights"
  | "business_intelligence.opportunities"
  | "business_intelligence.recommendations"
  | "marketplace.demand"
  | "marketplace.capacity";
type Props = {
  kind: Kind;
  result: unknown;
  categoryNames: Readonly<Record<string, string>>;
};
const headings = {
  "business_intelligence.insights": "İşletme analizleri",
  "business_intelligence.opportunities": "Müşteri kazanım fırsatları",
  "business_intelligence.recommendations": "Büyüme önerileri",
  "marketplace.demand": "Hizmet talebi gözlemleri",
  "marketplace.capacity": "Kapasite gözlemleri",
} as const;
import { marketplaceObservationView } from "@beauty-platform/types";
export { marketplaceObservationView };
// Parent supplies actual tool identity and authorized business-scoped response.
// Observations are historical, not live booking availability or verified conversions.
export function BusinessAssistantResult({
  kind,
  result,
  categoryNames,
}: Props) {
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
  const cards = businessResultCards(result).filter(
    (card) => card.kind === expected,
  );
  return (
    <View style={{ gap: 8 }}>
      <Text>{headings[kind]}</Text>
      {!cards.length && <Text>Gösterilebilir analiz kaydı bulunamadı.</Text>}
      {cards.map((card, index) => {
        const categoryName = Object.prototype.hasOwnProperty.call(
          categoryNames,
          card.category,
        )
          ? categoryNames[card.category]
          : undefined;
        const label =
          typeof categoryName === "string" && categoryName.trim()
            ? categoryName
            : "Analiz kaydı";
        return (
          <Text key={index}>
            {label} · {new Date(card.observedAt).toLocaleDateString("tr-TR")}
          </Text>
        );
      })}
      <Text>
        Analizler tahmini fırsatlardır; gelir garantisi veya otomatik kampanya
        değildir.
      </Text>
    </View>
  );
}
