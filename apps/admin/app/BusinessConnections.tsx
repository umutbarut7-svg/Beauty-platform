"use client";

import { WhatsappInbox } from "./WhatsappInbox";
import { useState } from "react";
import { AnalyticsConnection } from "./AnalyticsConnection";
import { PlacesConnection } from "./PlacesConnection";
import { GoogleReviews } from "./GoogleReviews";
import { CalendarConnection } from "./CalendarConnection";
import { ExternalConnection } from "./ExternalConnection";
import { ProviderPublish } from "./ProviderPublish";
import {
  businessConnections,
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

export function BusinessConnections({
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
  const [connections, setConnections] =
    useState<
      Awaited<ReturnType<typeof businessConnections.readBusinessConnections>>
    >();
  const [whatsapp, setWhatsapp] =
    useState<Awaited<ReturnType<typeof provider.readWhatsappAccount>>>();
  async function refreshWhatsapp() {
    setWhatsapp(undefined);
    setWhatsapp(await provider.readWhatsappAccount(api, businessId));
  }
  const [google, setGoogle] =
    useState<Awaited<ReturnType<typeof provider.readGoogleConnection>>>();
  const [authorizationUrl, setAuthorizationUrl] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [accounts, setAccounts] =
    useState<Awaited<ReturnType<typeof provider.readGoogleAccounts>>>();
  const [account, setAccount] = useState("");
  const [locations, setLocations] =
    useState<Awaited<ReturnType<typeof provider.readGoogleLocations>>>();
  async function loadAccounts(cursor?: string) {
    const next = await provider.readGoogleAccounts(api, businessId, cursor);
    if (cursor && cursor === next.nextPageToken)
      throw new Error("Provider cursor did not advance");
    setAccounts((previous) =>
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
    if (!cursor) {
      setAccount("");
      setLocations(undefined);
    }
  }
  async function loadLocations(accountId: string, cursor?: string) {
    const next = await provider.readGoogleLocations(
      api,
      businessId,
      accountId,
      cursor,
    );
    if (cursor && cursor === next.nextPageToken)
      throw new Error("Provider cursor did not advance");
    setAccount(accountId);
    setLocations((previous) =>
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
  async function refreshGoogle() {
    setAuthorizationUrl("");
    setGoogle(await provider.readGoogleConnection(api, businessId));
  }
  async function disconnectGoogle() {
    await provider.disconnectGoogleConnection(api, businessId);
    setGoogle("DISCONNECTED");
    setAccounts(undefined);
    setLocations(undefined);
    setAccount("");
    setConfirmDisconnect(false);
  }
  return (
    <section aria-label="ORZELL ONE bağlantıları">
      <h3>ORZELL ONE bağlantıları</h3>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setConnections(
              await businessConnections.readBusinessConnections(
                api,
                businessId,
              ),
            );
          })
        }
      >
        {connections ? "Bağlantı listesini yenile" : "Bağlantıları göster"}
      </button>
      <h4>Google hesap yetkisi</h4>
      {google && <p role="status">{provider.googleConnectionLabels[google]}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(refreshGoogle)}
      >
        Google yetkisini kontrol et
      </button>
      {google === "DISCONNECTED" && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setAuthorizationUrl(
                await provider.authorizeGoogleConnection(api, businessId),
              );
            })
          }
        >
          Google yetkilendirmesini hazırla
        </button>
      )}
      {authorizationUrl && (
        <a
          href={authorizationUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => setAuthorizationUrl("")}
        >
          Google’da yetkilendir
        </a>
      )}
      {google === "CONNECTED" && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (confirmDisconnect) void run(disconnectGoogle);
            else setConfirmDisconnect(true);
          }}
        >
          {confirmDisconnect
            ? "ORZELL yetki kaydını kaldırmayı onayla"
            : "ORZELL yetki kaydını kaldır"}
        </button>
      )}
      {confirmDisconnect && (
        <button
          type="button"
          disabled={busy}
          onClick={() => setConfirmDisconnect(false)}
        >
          Vazgeç
        </button>
      )}
      {google === "CONNECTED" && (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => loadAccounts())}
          >
            Google işletme hesaplarını getir
          </button>
          {accounts?.items.map((item) => (
            <button
              key={item.id}
              type="button"
              disabled={busy}
              onClick={() => void run(() => loadLocations(item.id))}
            >
              {item.name} konumları
            </button>
          ))}
          {accounts?.nextPageToken && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  loadAccounts(accounts.nextPageToken ?? undefined),
                )
              }
            >
              Daha fazla hesap
            </button>
          )}
          {locations && (
            <ul>
              {locations.items.map((item) => (
                <li key={item.id}>{item.name}</li>
              ))}
            </ul>
          )}
          {locations?.items.length === 0 && <p>Konum bulunamadı.</p>}
          {locations?.nextPageToken && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  loadLocations(account, locations.nextPageToken ?? undefined),
                )
              }
            >
              Daha fazla konum
            </button>
          )}
        </>
      )}
      {google === "CONNECTED" && account && !!locations?.items.length && (
        <ProviderPublish
          key={account}
          api={api}
          businessId={businessId}
          accountId={account}
          locations={locations.items}
          busy={busy}
          run={run}
        />
      )}
      <PlacesConnection
        key={"PlacesConnection:" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <CalendarConnection
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      {google === "CONNECTED" && account && !!locations?.items.length && (
        <GoogleReviews
          key={businessId + ":" + account}
          api={api}
          businessId={businessId}
          accountId={account}
          locations={locations.items}
          busy={busy}
          run={run}
        />
      )}
      <AnalyticsConnection
        key={"AnalyticsConnection:" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <ExternalConnection
        api={api}
        businessId={businessId}
        kind="GOOGLE_ADS"
        busy={busy}
        run={run}
      />
      <ExternalConnection
        api={api}
        businessId={businessId}
        kind="META"
        busy={busy}
        run={run}
      />
      <ExternalConnection
        api={api}
        businessId={businessId}
        kind="YOUTUBE"
        busy={busy}
        run={run}
      />
      <ExternalConnection
        api={api}
        businessId={businessId}
        kind="TIKTOK"
        busy={busy}
        run={run}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(refreshWhatsapp)}
      >
        WhatsApp işletme hesabını kontrol et
      </button>
      {whatsapp && <p>WhatsApp Business · {whatsapp.name}</p>}
      <WhatsappInbox
        key={"WhatsappInbox:" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      {connections && (
        <>
          <h4>ORZELL iş akışları</h4>
          <ul>
            {connections.workflows.map((workflow) => (
              <li key={workflow.id}>
                <a href={`#one-${workflow.destination}`}>{workflow.label}</a> ·{" "}
                {workflow.description}
              </li>
            ))}
          </ul>
          <h4>Sağlayıcı onayı gerektiren bağlantılar</h4>
          <ul>
            {connections.external.map(({ id, label }) => (
              <li key={id}>{label}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
