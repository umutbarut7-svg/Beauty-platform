import { ActionButton } from "./ActionButton";
import { WhatsappInbox } from "./WhatsappInbox";
import { useState } from "react";
import { AnalyticsConnection } from "./AnalyticsConnection";
import { PlacesConnection } from "./PlacesConnection";
import { GoogleReviews } from "./GoogleReviews";
import { CalendarConnection } from "./CalendarConnection";
import { ExternalConnection } from "./ExternalConnection";
import { ProviderPublish } from "./ProviderPublish";
import { Linking, View } from "react-native";
import {
  businessConnections,
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text } from "./ui";

export function BusinessConnections({
  api,
  businessId,
  busy,
  run,
  onOpen,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onOpen: (
    destination: "finance" | "assistant" | "growth" | "bookings" | "b2b",
  ) => void;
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
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header">ORZELL ONE bağlantıları</Text>
      <ActionButton
        title={
          connections ? "Bağlantı listesini yenile" : "Bağlantıları göster"
        }
        disabled={busy}
        onPress={() =>
          void run(async () => {
            setConnections(
              await businessConnections.readBusinessConnections(
                api,
                businessId,
              ),
            );
          })
        }
      />
      <Text accessibilityRole="header">Google hesap yetkisi</Text>
      {google && (
        <Text accessibilityLiveRegion="polite">
          {provider.googleConnectionLabels[google]}
        </Text>
      )}
      <ActionButton
        title="Google yetkisini kontrol et"
        disabled={busy}
        onPress={() => void run(refreshGoogle)}
      />
      {google === "DISCONNECTED" && (
        <ActionButton
          title="Google yetkilendirmesini aç"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await Linking.openURL(
                await provider.authorizeGoogleConnection(api, businessId),
              );
            })
          }
        />
      )}
      {google === "CONNECTED" && (
        <ActionButton
          title={
            confirmDisconnect
              ? "ORZELL yetki kaydını kaldırmayı onayla"
              : "ORZELL yetki kaydını kaldır"
          }
          disabled={busy}
          onPress={() => {
            if (confirmDisconnect) void run(disconnectGoogle);
            else setConfirmDisconnect(true);
          }}
        />
      )}
      {confirmDisconnect && (
        <ActionButton
          title="Vazgeç"
          disabled={busy}
          onPress={() => setConfirmDisconnect(false)}
        />
      )}
      {google === "CONNECTED" && (
        <>
          <ActionButton
            title="Google işletme hesaplarını getir"
            disabled={busy}
            onPress={() => void run(() => loadAccounts())}
          />
          {accounts?.items.map((item) => (
            <ActionButton
              key={item.id}
              title={item.name + " konumları"}
              disabled={busy}
              onPress={() => void run(() => loadLocations(item.id))}
            />
          ))}
          {accounts?.nextPageToken && (
            <ActionButton
              title="Daha fazla hesap"
              disabled={busy}
              onPress={() =>
                void run(() =>
                  loadAccounts(accounts.nextPageToken ?? undefined),
                )
              }
            />
          )}
          {locations?.items.map((item) => (
            <Text key={item.id}>{item.name}</Text>
          ))}
          {locations?.items.length === 0 && <Text>Konum bulunamadı.</Text>}
          {locations?.nextPageToken && (
            <ActionButton
              title="Daha fazla konum"
              disabled={busy}
              onPress={() =>
                void run(() =>
                  loadLocations(account, locations.nextPageToken ?? undefined),
                )
              }
            />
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
      <ActionButton
        title="WhatsApp işletme hesabını kontrol et"
        disabled={busy}
        onPress={() => void run(refreshWhatsapp)}
      />
      {whatsapp && <Text>WhatsApp Business · {whatsapp.name}</Text>}
      <WhatsappInbox
        key={"WhatsappInbox:" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      {connections && (
        <>
          {connections.workflows.map((workflow) => (
            <View key={workflow.id}>
              <ActionButton
                title={workflow.label}
                disabled={busy}
                onPress={() => onOpen(workflow.destination)}
              />
              <Text>{workflow.description}</Text>
            </View>
          ))}
          <Text accessibilityRole="header">
            Sağlayıcı onayı gerektiren bağlantılar
          </Text>
          {connections.external.map(({ id, label }) => (
            <Text key={id}>{label}</Text>
          ))}
        </>
      )}
    </View>
  );
}
