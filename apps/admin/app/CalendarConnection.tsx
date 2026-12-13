"use client";

import { CalendarEventsPilot } from "./CalendarEventsPilot";
import { useState } from "react";
import {
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

export function CalendarConnection({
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
  const kind = "GOOGLE_CALENDAR";
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof provider.readProviderConnection>>>();
  const [page, setPage] =
    useState<Awaited<ReturnType<typeof provider.readGoogleCalendarList>>>();
  const [confirm, setConfirm] = useState(false);
  const [url, setUrl] = useState("");
  async function refresh() {
    const next = await provider.readProviderConnection(api, businessId, kind);
    setStatus(next);
    setConfirm(false);
    if (next !== "CONNECTED") setPage(undefined);
  }
  async function load(cursor?: string) {
    const next = await provider.readGoogleCalendarList(api, businessId, cursor);
    setPage((previous) =>
      cursor && previous
        ? {
            ...next,
            items: [
              ...previous.items,
              ...next.items.filter(
                (item) => !previous.items.some(({ id }) => id === item.id),
              ),
            ],
          }
        : next,
    );
  }
  async function disconnect() {
    await provider.disconnectProviderConnection(api, businessId, kind);
    setStatus("DISCONNECTED");
    setPage(undefined);
    setConfirm(false);
  }
  const action = (label: string, onClick: () => void) => (
    <button type="button" disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <section aria-label="Google Takvim">
      <h4>Google Takvim</h4>
      {status && <p>{provider.googleConnectionLabels[status]}</p>}
      {action("Takvim yetkisini kontrol et", () => void run(refresh))}

      {status === "DISCONNECTED" &&
        action(
          "Takvim yetkilendirmesini hazırla",
          () =>
            void run(async () => {
              setUrl(
                await provider.authorizeProviderConnection(
                  api,
                  businessId,
                  kind,
                ),
              );
            }),
        )}
      {status === "DISCONNECTED" && url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setUrl("")}
        >
          Google Takvim yetkilendirmesini aç
        </a>
      )}

      {status === "CONNECTED" && (
        <>
          {action("Takvimleri getir", () => void run(() => load()))}
          {page?.items.map((item) => (
            <p key={item.id}>
              {item.summary}
              {item.primary ? " · Birincil" : ""}
            </p>
          ))}
          {page?.items.length === 0 && <p>Takvim bulunamadı.</p>}
          {page?.nextPageToken &&
            action(
              "Daha fazla takvim",
              () => void run(() => load(page.nextPageToken ?? undefined)),
            )}
          {action(
            confirm
              ? "Yerel takvim yetkisini kaldırmayı onayla"
              : "ORZELL takvim yetki kaydını kaldır",
            () => {
              if (confirm) void run(disconnect);
              else setConfirm(true);
            },
          )}
          {confirm && action("Vazgeç", () => setConfirm(false))}
        </>
      )}
      <CalendarEventsPilot
        key={businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
    </section>
  );
}
