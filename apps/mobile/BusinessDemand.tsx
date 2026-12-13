import { AppText as Text, createThemedStyles } from "./ui";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { businessGrowth as g, type MvpApiClient } from "@beauty-platform/types";

const windows = ["Son 7 gün", "Son 30 gün", "Son 90 gün"] as const;
const timestamp = (value: string) => new Date(value).toLocaleString("tr-TR");

export function BusinessDemand({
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
  const styles = useStyles();
  const [window, setWindow] = useState<g.DemandWindow>("ROLLING_30_DAYS");
  const [data, setData] = useState<g.DemandDashboard | null>(null);
  const [failed, setFailed] = useState(false);
  async function load(reviewId?: string) {
    const current = data;
    setData(null);
    setFailed(false);
    try {
      if (reviewId && current)
        await g.reviewDemandSignal(api, current, reviewId);
      setData(await g.readDemandDashboard(api, businessId, window));
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Talep görünümü</Text>
      <Text>
        Seçilen döneme ait son 20 kayıt gösterilir. Kayıtlar farklı olayları
        temsil edebilir; benzersiz müşteri veya toplam talep sayısı değildir.
      </Text>
      <View style={styles.row}>
        {g.demandWindows.map((value, index) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={`Talep dönemi: ${windows[index]}`}
            accessibilityState={{ selected: window === value }}
            disabled={busy}
            style={styles.button}
            onPress={() => {
              setWindow(value);
              setData(null);
              setFailed(false);
            }}
          >
            <Text style={styles.white}>
              {windows[index]}
              {window === value ? " ✓" : ""}
            </Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Talep verilerini yükle"
        disabled={busy}
        style={styles.button}
        onPress={() => void run(load)}
      >
        <Text style={styles.white}>Talep verilerini yükle</Text>
      </Pressable>
      {failed ? (
        <Text accessibilityRole="alert">
          Talep verileri yüklenemedi. Yetkinizi ve bağlantınızı kontrol edip
          yeniden deneyin.
        </Text>
      ) : !data ? (
        <Text>Seçilen dönem için talep verilerini yükleyin.</Text>
      ) : (
        <>
          <Text>Talep özeti: {g.demandStates[data.status]}</Text>
          {data.snapshot && (
            <Text>
              Özet dönemi: {timestamp(data.snapshot.periodStart)} –{" "}
              {timestamp(data.snapshot.periodEnd)}. Son hesaplama:{" "}
              {timestamp(data.snapshot.observedAt)}.
            </Text>
          )}
          {!data.signals.length ? (
            <Text>
              Bu dönem için kayıtlı talep sinyali yok. Bu, talebin sıfır olduğu
              anlamına gelmez.
            </Text>
          ) : (
            data.signals.map((signal) => (
              <View key={signal.id} style={styles.signal}>
                <Text>
                  {g.demandNames[signal.signalType]}: {signal.value}
                </Text>
                <Text>{g.demandSources[signal.source]}</Text>
                <Text>{g.demandStates[signal.dataState]}</Text>
                <Text>Kayıt zamanı: {timestamp(signal.observedAt)}</Text>
                {signal.review && (
                  <Text>
                    Hizmet eşleşmesi talebi ·{" "}
                    {signal.review === "REVIEWED"
                      ? "İncelendi"
                      : "İnceleme bekliyor"}
                  </Text>
                )}
                {signal.review === "PENDING" && (
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    style={styles.button}
                    onPress={() => void run(() => load(signal.id))}
                  >
                    <Text style={styles.white}>İncelendi olarak işaretle</Text>
                  </Pressable>
                )}
              </View>
            ))
          )}
          <Text>Tahminler randevu, müşteri veya gelir garantisi değildir.</Text>
        </>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12, marginVertical: 16 },
    heading: { fontSize: 18, fontWeight: "600", color: palette.text },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    button: { padding: 12, backgroundColor: palette.primary, borderRadius: 8 },
    white: { color: "white" },
    signal: {
      gap: 6,
      padding: 12,
      backgroundColor: palette.raised,
      borderRadius: 8,
    },
  }),
);
