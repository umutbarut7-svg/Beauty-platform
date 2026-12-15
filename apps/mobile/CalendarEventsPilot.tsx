import { ActionButton } from "./ActionButton";
import { Linking, View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import {
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

const kind = "GOOGLE_CALENDAR_EVENTS";
const date = new Intl.DateTimeFormat("tr-TR", {
  dateStyle: "short",
  timeStyle: "short",
});
const range = (item: provider.GoogleCalendarCandidate) =>
  date.format(new Date(item.startsAt)) +
  " – " +
  date.format(new Date(item.endsAt)) +
  " · #" +
  item.appointmentId.slice(-8);

export function CalendarEventsPilot({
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
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof provider.readProviderConnection>>>();
  const [items, setItems] =
    useState<
      Array<
        | provider.GoogleCalendarCandidate
        | provider.GoogleCalendarReconciliationCandidate
      >
    >();
  const [selected, setSelected] = useState<
    | provider.GoogleCalendarCandidate
    | provider.GoogleCalendarReconciliationCandidate
  >();
  const [message, setMessage] = useState("");

  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const action = (label: string, handler: () => void) => (
    <ActionButton title={label} disabled={busy} onPress={handler} />
  );
  async function refresh() {
    const value = await provider.readProviderConnection(api, businessId, kind);
    setStatus(value);
    setConfirmDisconnect(false);
    if (value !== "CONNECTED") {
      setItems(undefined);
      setSelected(undefined);
      setMessage("");
    }
  }
  async function grant() {
    const url = await provider.authorizeProviderConnection(
      api,
      businessId,
      kind,
    );
    await Linking.openURL(url);
  }
  async function disconnect() {
    await provider.disconnectProviderConnection(api, businessId, kind);
    await refresh();
  }
  async function load() {
    setSelected(undefined);
    setMessage("");
    setItems(await provider.readGoogleCalendarCandidates(api, businessId));
  }
  async function loadReconciliation() {
    setSelected(undefined);
    setItems(undefined);
    setMessage("");
    const result = await provider.readGoogleCalendarReconciliationCandidates(
      api,
      businessId,
    );
    if (result.enabled) setItems(result.items);
    else setMessage("Takvim güncelleme pilotu kapalı.");
  }
  async function create(
    item:
      | provider.GoogleCalendarCandidate
      | provider.GoogleCalendarReconciliationCandidate,
  ) {
    setSelected(undefined);
    setMessage("Google Takvim kaydı doğrulanıyor.");
    try {
      if ("status" in item) {
        const state = await provider.reconcileGoogleCalendarEvent(
          api,
          businessId,
          item,
        );
        setMessage(
          state === "CANCELLED"
            ? "Google Takvim iptali doğrulandı."
            : state === "UPDATED"
              ? "Google Takvim saati güncellendi."
              : "Google Takvim saati güncel.",
        );
      } else {
        await provider.createGoogleCalendarEvent(api, businessId, item);
        setMessage("Google Takvim etkinliği doğrulandı.");
      }
    } catch (error) {
      setMessage(
        "Etkinlik sonucu doğrulanamadı. Yeniden kontrol etmeden önce güncel randevuları getir.",
      );
      setItems(undefined);
      throw error;
    }
  }

  return (
    <View style={{ gap: 8 }}>
      {action(
        "Takvim etkinlik pilotu yetkisini kontrol et",
        () => void run(refresh),
      )}
      {status && <Text>{provider.googleConnectionLabels[status]}</Text>}
      {status === "DISCONNECTED" &&
        action(
          "Takvim etkinlik pilotu yetkilendirmesini hazırla",
          () => void run(grant),
        )}

      {status === "CONNECTED" && (
        <>
          {action(
            "Takvime eklenebilecek randevuları getir",
            () => void run(load),
          )}
          {action(
            "Takvimde güncellenecek veya iptal edilecek randevuları getir",
            () => void run(loadReconciliation),
          )}
          {items?.length === 0 && (
            <Text>Bu işlem için randevu bulunamadı.</Text>
          )}
          {items?.map((item) => (
            <ActionButton
              key={item.appointmentId}
              title={
                range(item) +
                ("status" in item
                  ? item.status === "CANCELLED"
                    ? " · İptal"
                    : " · Saat güncelle"
                  : "")
              }
              disabled={busy}
              onPress={() => setSelected(item)}
            />
          ))}
          {selected && (
            <>
              <Text>
                {range(selected)} ·{" "}
                {"status" in selected
                  ? selected.status === "CANCELLED"
                    ? "ORZELL’e ait Google Takvim etkinliği iptal edilecek."
                    : "ORZELL’e ait Google Takvim etkinliğinin saati güncellenecek."
                  : "Google Takvim’e yalnızca saat aralığı ve ORZELL başlığı gönderilecek."}
              </Text>
              {action(
                "status" in selected
                  ? "Takvim değişikliğini onayla"
                  : "Takvim etkinliğini onayla",
                () => void run(() => create(selected)),
              )}
              {action("Vazgeç", () => setSelected(undefined))}
            </>
          )}
          {message && <Text accessibilityLiveRegion="polite">{message}</Text>}
          {action(
            confirmDisconnect
              ? "Takvim etkinlik yetkisini kaldırmayı onayla"
              : "Takvim etkinlik yetkisini kaldır",
            () => {
              if (confirmDisconnect) void run(disconnect);
              else setConfirmDisconnect(true);
            },
          )}
        </>
      )}
    </View>
  );
}
