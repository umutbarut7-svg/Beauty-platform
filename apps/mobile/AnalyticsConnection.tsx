import { ActionButton } from "./ActionButton";
import { Linking, View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import {
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

export function AnalyticsConnection({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const kind = "GOOGLE_ANALYTICS";
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof provider.readProviderConnection>>>();
  const [totals, setTotals] =
    useState<Awaited<ReturnType<typeof provider.readGoogleAnalyticsReport>>>();
  const [confirm, setConfirm] = useState(false);

  async function refresh() {
    const next = await provider.readProviderConnection(api, businessId, kind);
    setStatus(next);
    setConfirm(false);
    if (next !== "CONNECTED") setTotals(undefined);
  }
  async function load() {
    setTotals(await provider.readGoogleAnalyticsReport(api, businessId));
  }
  async function disconnect() {
    await provider.disconnectProviderConnection(api, businessId, kind);
    setStatus("DISCONNECTED");
    setTotals(undefined);
    setConfirm(false);
  }
  const action = (label: string, onPress: () => void) => (
    <ActionButton title={label} disabled={busy} onPress={onPress} />
  );
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Google Analytics</Text>
      {status && <Text>{provider.googleConnectionLabels[status]}</Text>}
      {action("Analytics yetkisini kontrol et", () => void run(refresh))}
      {status === "DISCONNECTED" &&
        action(
          "Analytics yetkilendirmesini aç",
          () =>
            void run(async () => {
              await Linking.openURL(
                await provider.authorizeProviderConnection(
                  api,
                  businessId,
                  kind,
                ),
              );
            }),
        )}
      {status === "CONNECTED" && (
        <>
          {action("Son 30 günlük raporu getir", () => void run(load))}
          {totals && (
            <>
              <Text>Aktif kullanıcı: {totals.activeUsers}</Text>
              <Text>Oturum: {totals.sessions}</Text>
              <Text>Görüntüleme: {totals.screenPageViews}</Text>
            </>
          )}
          {totals === null && <Text>Bu dönem için rapor verisi yok.</Text>}
          {action(
            confirm
              ? "Yerel Analytics yetkisini kaldırmayı onayla"
              : "ORZELL Analytics yetki kaydını kaldır",
            () => {
              if (confirm) void run(disconnect);
              else setConfirm(true);
            },
          )}
          {confirm && action("Vazgeç", () => setConfirm(false))}
        </>
      )}
    </View>
  );
}
