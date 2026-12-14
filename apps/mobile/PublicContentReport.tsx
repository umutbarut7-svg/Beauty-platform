import { useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

type Target = "PORTFOLIO" | "RATINGS";

export function PublicContentReport({
  api,
  businessId,
  hasRatings,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  hasRatings: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const [reported, setReported] = useState(false);

  async function send(value: Target) {
    const scope = `/businesses/${encodeURIComponent(businessId)}`;
    const path = `${scope}/public-content-reports`;
    await api.request(path, "POST", { target: value });
    setTarget(null);
    setReported(true);
  }

  return (
    <View style={{ gap: 8 }}>
      {target ? (
        <>
          <Text>
            {target === "PORTFOLIO"
              ? "Bu işletmenin herkese açık profilini bildir."
              : "Bu işletmenin herkese açık puan özetini bildir."}
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void run(() => send(target))}
          >
            <Text>Şikâyeti gönder</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => setTarget(null)}
          >
            <Text>Vazgeç</Text>
          </Pressable>
        </>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => setTarget("PORTFOLIO")}
          >
            <Text>İşletme profilini bildir</Text>
          </Pressable>
          {hasRatings && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => setTarget("RATINGS")}
            >
              <Text>Puan özetini bildir</Text>
            </Pressable>
          )}
        </>
      )}
      {reported && (
        <Text accessibilityLiveRegion="polite">
          Şikâyet moderasyon ekibine iletildi.
        </Text>
      )}
    </View>
  );
}
