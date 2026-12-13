"use client";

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
  date.format(new Date(item.endsAt));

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
  const [items, setItems] = useState<provider.GoogleCalendarCandidate[]>();
  const [selected, setSelected] = useState<provider.GoogleCalendarCandidate>();
  const [message, setMessage] = useState("");
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const action = (label: string, handler: () => void) => (
    <button type="button" disabled={busy} onClick={handler}>
      {label}
    </button>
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
    setAuthorizationUrl(url);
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
  async function create(item: provider.GoogleCalendarCandidate) {
    setSelected(undefined);
    setMessage("Google Takvim kaydı doğrulanıyor.");
    try {
      await provider.createGoogleCalendarEvent(api, businessId, item);
      setMessage("Google Takvim etkinliği doğrulandı.");
    } catch (error) {
      setMessage(
        "Etkinlik sonucu doğrulanamadı. Yeniden kontrol etmeden önce güncel randevuları getir.",
      );
      setItems(undefined);
      throw error;
    }
  }

  return (
    <section aria-label="Google Takvim etkinlik pilotu">
      {action(
        "Takvim etkinlik pilotu yetkisini kontrol et",
        () => void run(refresh),
      )}
      {status && <p>{provider.googleConnectionLabels[status]}</p>}
      {status === "DISCONNECTED" &&
        action(
          "Takvim etkinlik pilotu yetkilendirmesini hazırla",
          () => void run(grant),
        )}
      {status === "DISCONNECTED" && authorizationUrl && (
        <a
          href={authorizationUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setAuthorizationUrl("")}
        >
          Google Takvim etkinlik yetkilendirmesini aç
        </a>
      )}
      {status === "CONNECTED" && (
        <>
          {action(
            "Takvime eklenebilecek randevuları getir",
            () => void run(load),
          )}
          {items?.length === 0 && <p>Yaklaşan onaylı randevu bulunamadı.</p>}
          {items?.map((item) => (
            <button
              type="button"
              key={item.appointmentId}
              disabled={busy}
              onClick={() => setSelected(item)}
            >
              {range(item)}
            </button>
          ))}
          {selected && (
            <>
              <p>
                {range(selected)} · Google Takvim'e yalnızca saat aralığı ve
                ORZELL başlığı gönderilecek.
              </p>
              {action(
                "Takvim etkinliğini onayla",
                () => void run(() => create(selected)),
              )}
              {action("Vazgeç", () => setSelected(undefined))}
            </>
          )}
          {message && <p role="status">{message}</p>}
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
    </section>
  );
}
