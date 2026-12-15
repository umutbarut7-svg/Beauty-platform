import { ActionButton } from "./ActionButton";
import { View } from "react-native";
import { AppText as Text } from "./ui";
import { beautyContextView } from "./beauty-assistant-results";
import { careSuggestions } from "./assistant-care-suggestions";
import { completedServiceHistory } from "./assistant-service-history";

type Kind =
  | "beauty_dna.context"
  | "prediction.next_service"
  | "prediction.maintenance_window"
  | "customer.service_history";
type Props = {
  kind: Kind;
  result: unknown;
  now: number;
  serviceNames: Readonly<Record<string, string>>;
  busy: boolean;
  onChooseService: (suggestion: {
    serviceId: string;
    expiresAt: string;
  }) => void;
};
// Parent must supply a completed, authorized own-customer response and its actual tool kind.
// Never infer tool kind from arbitrary result fields or display private identifiers.
export function CustomerAssistantResult({
  kind,
  result,
  now,
  serviceNames,
  busy,
  onChooseService,
}: Props) {
  const name = (id: string) =>
    Object.prototype.hasOwnProperty.call(serviceNames, id) &&
    typeof serviceNames[id] === "string" &&
    serviceNames[id].trim()
      ? serviceNames[id]
      : "Hizmet bilgisi mevcut değil";
  if (kind === "beauty_dna.context") {
    const view = beautyContextView(result);
    return (
      <View style={{ gap: 8 }}>
        <Text>Bakım tercihleri</Text>
        {view.state !== "available" ? (
          <Text>Gösterilebilir yeterli tercih bilgisi yok.</Text>
        ) : (
          view.preferences.map((item, index) => (
            <Text key={index}>
              {item.value} ·{" "}
              {item.certainty === "SUPPORTED"
                ? "Verilerle desteklenen tercih"
                : "Olası tercih"}
            </Text>
          ))
        )}
        <Text>Tercihler kesin sonuç veya tıbbi değerlendirme değildir.</Text>
      </View>
    );
  }
  if (kind === "customer.service_history") {
    const view = completedServiceHistory(result);
    return (
      <View style={{ gap: 8 }}>
        <Text>Tamamlanan hizmetler</Text>
        {view.state === "empty" && <Text>Tamamlanmış hizmet kaydı yok.</Text>}
        {view.state === "unavailable" && (
          <Text>Hizmet geçmişi doğrulanamadı.</Text>
        )}
        {view.items.map((item) => (
          <Text key={item.appointmentId}>
            {name(item.serviceId)} ·{" "}
            {new Date(item.startsAt).toLocaleDateString("tr-TR")}
          </Text>
        ))}
        <Text>
          Hizmet geçmişi, doğrulanmış sonuç veya ödeme kaydı değildir.
        </Text>
      </View>
    );
  }
  const suggestions = careSuggestions(result, now).filter((item) =>
    kind === "prediction.next_service"
      ? item.kind === "service"
      : item.kind === "maintenance",
  );
  return (
    <View style={{ gap: 8 }}>
      <Text>Geçmiş hizmetlere dayalı öneri</Text>
      {!suggestions.length && <Text>Güncel öneri bulunamadı.</Text>}
      {suggestions.map((item) => (
        <View key={item.kind} style={{ gap: 4 }}>
          {item.kind === "maintenance" && (
            <Text>
              {new Date(item.windowStart).toLocaleDateString("tr-TR")} –{" "}
              {new Date(item.windowEnd).toLocaleDateString("tr-TR")}
            </Text>
          )}
          {item.serviceId && <Text>{name(item.serviceId)}</Text>}
          {item.serviceId && (
            <ActionButton
              title="Önerilen hizmetin randevu seçeneklerini gör"
              disabled={busy}
              onPress={() => {
                if (item.serviceId)
                  onChooseService({
                    serviceId: item.serviceId,
                    expiresAt: item.expiresAt,
                  });
              }}
            />
          )}
        </View>
      ))}
      <Text>
        Bu öneri zorunlu bakım, tıbbi tavsiye veya kesin sonuç değildir.
      </Text>
    </View>
  );
}
