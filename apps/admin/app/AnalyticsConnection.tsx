"use client";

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
  const [url, setUrl] = useState("");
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
  const action = (label: string, onClick: () => void) => (
    <button type="button" disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <section aria-label="Google Analytics">
      <h4>Google Analytics</h4>
      {status && <p>{provider.googleConnectionLabels[status]}</p>}
      {action("Analytics yetkisini kontrol et", () => void run(refresh))}

      {status === "DISCONNECTED" &&
        action(
          "Analytics yetkilendirmesini hazırla",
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
          Google Analytics yetkilendirmesini aç
        </a>
      )}

      {status === "CONNECTED" && (
        <>
          {action("Son 30 günlük raporu getir", () => void run(load))}
          {totals && (
            <>
              <p>Aktif kullanıcı: {totals.activeUsers}</p>
              <p>Oturum: {totals.sessions}</p>
              <p>Görüntüleme: {totals.screenPageViews}</p>
            </>
          )}
          {totals === null && <p>Bu dönem için rapor verisi yok.</p>}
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
    </section>
  );
}
