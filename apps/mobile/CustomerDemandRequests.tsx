import { useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  customerDemand as demand,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";

type Props = {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onCheck: (id: string) => Promise<void>;
  initialService?: string;
  initialCity?: string;
};

export function CustomerDemandRequests({
  api,
  busy,
  run,
  onCheck,
  initialService = "",
  initialCity = "",
}: Props) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [service, setService] = useState(initialService);
  const [city, setCity] = useState(initialCity);
  const [consent, setConsent] = useState(false);
  const [notify, setNotify] = useState(false);
  const [items, setItems] = useState<Awaited<
    ReturnType<typeof demand.readDemands>
  > | null>(null);
  const [confirmation, setConfirmation] = useState<{
    id: string;
    remove: boolean;
  } | null>(null);
  const [notice, setNotice] = useState("");

  const button = (
    label: string,
    action: () => Promise<void>,
    disabled = busy,
  ) => (
    <Pressable
      style={{ minHeight: 48, justifyContent: "center" }}
      accessibilityRole="button"
      disabled={disabled}
      onPress={() => void run(action)}
    >
      <Text style={[styles.action, disabled && styles.disabled]}>{label}</Text>
    </Pressable>
  );

  function resetConsent() {
    setConsent(false);
    setNotify(false);
  }

  async function refresh() {
    setItems(null);
    setConfirmation(null);
    setItems(await demand.readDemands(api));
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Hizmet taleplerim</Text>
      <Text>
        Talep için yalnızca hizmet ve şehir yaz. Sağlık veya iletişim bilgisi
        paylaşma.
      </Text>
      <TextInput
        accessibilityLabel="Hizmet"
        placeholder="Hizmet"
        placeholderTextColor={palette.muted}
        style={styles.field}
        value={service}
        maxLength={120}
        editable={!busy}
        onChangeText={(text) => {
          setService(text);
          resetConsent();
        }}
      />
      <TextInput
        accessibilityLabel="Şehir"
        placeholder="Şehir"
        placeholderTextColor={palette.muted}
        style={styles.field}
        value={city}
        maxLength={100}
        editable={!busy}
        onChangeText={(text) => {
          setCity(text);
          resetConsent();
        }}
      />
      <Pressable
        style={{ minHeight: 48, justifyContent: "center" }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: consent, disabled: busy }}
        disabled={busy}
        onPress={() => {
          setConsent(!consent);
          if (consent) setNotify(false);
        }}
      >
        <Text style={styles.option}>
          {consent ? "✓ " : ""}Talebimin kaydedilmesini ve uygun işletmeler için
          kimlik bilgisi içermeyen bir talep sinyali oluşturulmasını
          onaylıyorum.
        </Text>
      </Pressable>
      <Pressable
        style={{ minHeight: 48, justifyContent: "center" }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: notify, disabled: busy || !consent }}
        disabled={busy || !consent}
        onPress={() => setNotify(!notify)}
      >
        <Text style={[styles.option, !consent && styles.disabled]}>
          {notify ? "✓ " : ""}En fazla 7 otomatik kontrol ve uygun seçenek
          bulunursa uygulama içi bildirim istiyorum.
        </Text>
      </Pressable>
      {button(
        "Talebi kaydet",
        async () => {
          setNotice("");
          await demand.createDemand(api, service, city, consent, notify);
          setService("");
          setCity("");
          resetConsent();
          setNotice("Talep kaydedildi.");
          await refresh();
        },
        busy || !consent || service.trim().length < 2 || city.trim().length < 2,
      )}
      {button("Taleplerimi yükle", refresh)}
      {notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {items?.length === 0 && <Text>Kayıtlı hizmet talebi yok.</Text>}
      {items?.map((item) => (
        <View key={item.id} style={styles.panel}>
          <Text>
            {item.service} · {item.city} ·{" "}
            {item.status === "REVIEWED"
              ? "İşletme tarafından incelendi"
              : item.status === "PENDING"
                ? "Bekliyor"
                : "Daha önce seçenek bulundu"}
          </Text>
          {button("Güncel seçenekleri kontrol et", () => onCheck(item.id))}
          {confirmation?.id === item.id ? (
            <>
              <Text>
                {confirmation.remove
                  ? "Talep, uygulama içi bildirim ve doğrudan talep sinyalleri kaldırılacak."
                  : "Otomatik kontrol ve mevcut bildirim durdurulacak."}
              </Text>
              {button("Onayla", async () => {
                const remove = confirmation.remove;
                setNotice("");
                await demand.stopDemand(api, item.id, remove);
                setNotice(
                  remove ? "Talep kaldırıldı." : "Otomatik kontrol durduruldu.",
                );
                await refresh();
              })}
              {button("Vazgeç", async () => setConfirmation(null))}
            </>
          ) : (
            <>
              {button("Otomatik kontrolü durdur", async () =>
                setConfirmation({ id: item.id, remove: false }),
              )}
              {button("Talebi kaldır", async () =>
                setConfirmation({ id: item.id, remove: true }),
              )}
            </>
          )}
        </View>
      ))}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12 },
    heading: { fontSize: 18, fontWeight: "600" },
    field: {
      minHeight: 48,
      backgroundColor: palette.field,
      color: palette.text,
      padding: 12,
      borderRadius: 8,
    },
    option: { paddingVertical: 6 },
    action: { color: palette.lavender, paddingVertical: 6, fontWeight: "600" },
    disabled: { opacity: 0.5 },
  }),
);
