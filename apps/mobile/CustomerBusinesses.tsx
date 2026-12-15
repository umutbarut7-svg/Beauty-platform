import { useState } from "react";
import { Pressable, View } from "react-native";
import { customerAssistant, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function CustomerBusinesses({
  api,
  actorId,
  busy,
  run,
  onChoose,
}: {
  api: MvpApiClient;
  actorId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onChoose: (businessId: string) => Promise<void>;
}) {
  const palette = useOrzellPalette();
  const [businesses, setBusinesses] = useState<
    customerAssistant.BusinessChoice[] | null
  >(null);

  async function refresh() {
    setBusinesses(null);
    setBusinesses(await customerAssistant.readChoices(api, actorId));
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Bağlı işletmelerim
      </Text>
      <Pressable
        style={{ minHeight: 48, justifyContent: "center" }}
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(refresh)}
      >
        <Text style={{ color: palette.lavender }}>
          İşletmelerimi {businesses ? "yenile" : "göster"}
        </Text>
      </Pressable>
      {businesses?.length === 0 && <Text>Bağlı işletme bulunamadı.</Text>}
      {businesses?.map((business) => (
        <Pressable
          style={{ minHeight: 48, justifyContent: "center" }}
          key={business.businessId}
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void run(() => onChoose(business.businessId))}
        >
          <Text style={{ color: palette.lavender }}>
            {business.name} hizmetlerini göster
          </Text>
        </Pressable>
      ))}
    </View>
  );
}
