import { ActionButton } from "./ActionButton";
import { TiktokDirect } from "./TiktokDirect";
import { Linking, View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import {
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";
import { TiktokInbox } from "./TiktokInbox";
import { ProviderPublish } from "./ProviderPublish";

export function ExternalConnection({
  api,
  businessId,
  kind,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  kind: "META" | "YOUTUBE" | "TIKTOK" | "GOOGLE_ADS";
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const title = {
    META: "Meta",
    YOUTUBE: "YouTube",
    TIKTOK: "TikTok",
    GOOGLE_ADS: "Google Ads",
  }[kind];
  const [status, setStatus] =
    useState<Awaited<ReturnType<typeof provider.readProviderConnection>>>();
  const [confirm, setConfirm] = useState(false);
  const [pages, setPages] =
    useState<Awaited<ReturnType<typeof provider.readMetaPages>>>();
  const [channels, setChannels] =
    useState<Awaited<ReturnType<typeof provider.readYoutubeInventory>>>();
  const [videos, setVideos] =
    useState<Awaited<ReturnType<typeof provider.readYoutubeInventory>>>();
  const [channelId, setChannelId] = useState("");

  const [tiktokProfile, setTiktokProfile] = useState("");
  const [tiktokVideos, setTiktokVideos] =
    useState<Awaited<ReturnType<typeof provider.readTiktokVideos>>>();
  async function loadTiktokVideos(cursor?: string) {
    const next = await provider.readTiktokVideos(api, businessId, cursor);
    if (cursor && cursor === next.nextPageToken)
      throw new Error("Provider cursor did not advance");
    setTiktokVideos((previous) =>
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
  const [adAccounts, setAdAccounts] =
    useState<Awaited<ReturnType<typeof provider.readMetaAdAccounts>>>();
  const [adMetrics, setAdMetrics] =
    useState<Awaited<ReturnType<typeof provider.readMetaAdInsights>>>();
  const [adName, setAdName] = useState("");
  async function loadAdAccounts(cursor?: string) {
    const next = await provider.readMetaAdAccounts(api, businessId, cursor);
    if (cursor && cursor === next.nextCursor)
      throw new Error("Provider cursor did not advance");
    setAdAccounts((previous) =>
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
      setAdMetrics(undefined);
      setAdName("");
    }
  }
  const [googleAdAccounts, setGoogleAdAccounts] =
    useState<Awaited<ReturnType<typeof provider.readGoogleAdAccounts>>>();
  function clearInventory() {
    setGoogleAdAccounts(undefined);
    setPages(undefined);
    setChannels(undefined);
    setVideos(undefined);
    setChannelId("");
    setTiktokProfile("");
    setTiktokVideos(undefined);
    setAdAccounts(undefined);
    setAdMetrics(undefined);
    setAdName("");
  }
  async function refresh() {
    const next = await provider.readProviderConnection(api, businessId, kind);
    setStatus(next);
    setConfirm(false);
    if (next !== "CONNECTED") clearInventory();
  }
  async function disconnect() {
    await provider.disconnectProviderConnection(api, businessId, kind);
    setStatus("DISCONNECTED");
    setConfirm(false);
    clearInventory();
  }
  async function loadPages(cursor?: string) {
    const next = await provider.readMetaPages(api, businessId, cursor);
    if (cursor && cursor === next.nextCursor)
      throw new Error("Provider cursor did not advance");
    setPages((previous) =>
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
  async function loadYoutube(channel?: string, cursor?: string) {
    const next = await provider.readYoutubeInventory(
      api,
      businessId,
      channel,
      cursor,
    );
    if (cursor && cursor === next.nextPageToken)
      throw new Error("Provider cursor did not advance");
    const merge = (previous: typeof next | undefined) =>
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
        : next;
    if (channel) {
      setChannelId(channel);
      setVideos(merge);
    } else {
      setChannels(merge);
      if (!cursor) setVideos(undefined);
    }
  }
  const action = (label: string, onPress: () => void) => (
    <ActionButton title={label} disabled={busy} onPress={onPress} />
  );
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">{title} hesap yetkisi</Text>
      {status && <Text>{provider.googleConnectionLabels[status]}</Text>}
      {action("Yetkiyi kontrol et", () => void run(refresh))}
      {status === "DISCONNECTED" &&
        action(
          "Yetkilendirmeyi aç",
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
      {status === "CONNECTED" &&
        action(
          confirm
            ? "ORZELL yetki kaydını kaldırmayı onayla"
            : "ORZELL yetki kaydını kaldır",
          () => {
            if (confirm) void run(disconnect);
            else setConfirm(true);
          },
        )}
      {confirm && action("Vazgeç", () => setConfirm(false))}
      {status === "CONNECTED" && kind === "GOOGLE_ADS" && (
        <>
          <ActionButton
            title="Erişilebilir Google Ads hesaplarını getir"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                setGoogleAdAccounts(
                  await provider.readGoogleAdAccounts(api, businessId),
                );
              })
            }
          />
          {googleAdAccounts &&
            (googleAdAccounts.length > 0 ? (
              googleAdAccounts.map(({ id }) => <Text key={id}>{id}</Text>)
            ) : (
              <Text>Doğrudan erişilebilen hesap yok.</Text>
            ))}
        </>
      )}
      {kind === "TIKTOK" && (
        <TiktokDirect
          key={businessId}
          api={api}
          businessId={businessId}
          busy={busy}
          run={run}
        />
      )}
      {status === "CONNECTED" && kind === "TIKTOK" && (
        <>
          {action(
            "TikTok profilini getir",
            () =>
              void run(async () =>
                setTiktokProfile(
                  await provider.readTiktokProfile(api, businessId),
                ),
              ),
          )}
          {tiktokProfile && <Text>{tiktokProfile}</Text>}
          {action(
            "Herkese açık TikTok videolarını getir",
            () => void run(() => loadTiktokVideos()),
          )}
          {tiktokVideos?.items.map((item) => (
            <Text key={item.id}>{item.title}</Text>
          ))}
          {tiktokVideos?.items.length === 0 && <Text>Video bulunamadı.</Text>}
          {tiktokVideos?.nextPageToken &&
            action(
              "Daha fazla video",
              () =>
                void run(() =>
                  loadTiktokVideos(tiktokVideos.nextPageToken ?? undefined),
                ),
            )}
          <TiktokInbox
            api={api}
            businessId={businessId}
            busy={busy}
            run={run}
          />
        </>
      )}
      {status === "CONNECTED" && kind === "META" && (
        <>
          {action(
            "Meta reklam hesaplarını getir",
            () => void run(() => loadAdAccounts()),
          )}
          {adAccounts?.items.map((item) => (
            <View key={item.id}>
              {action(
                item.name + " ölçümleri",
                () =>
                  void run(async () => {
                    const metrics = await provider.readMetaAdInsights(
                      api,
                      businessId,
                      item,
                    );
                    setAdName(item.name);
                    setAdMetrics(metrics);
                  }),
              )}
            </View>
          ))}
          {adAccounts?.nextCursor &&
            action(
              "Daha fazla reklam hesabı",
              () =>
                void run(() =>
                  loadAdAccounts(adAccounts.nextCursor ?? undefined),
                ),
            )}
          {adAccounts?.items.length === 0 && (
            <Text>Reklam hesabı bulunamadı.</Text>
          )}
          {adMetrics === null && (
            <Text>{adName} · Son 7 güne ait ölçüm yok.</Text>
          )}
          {adMetrics && (
            <Text>
              {adName} · {adMetrics.startDate} – {adMetrics.endDate} ·{" "}
              {adMetrics.spend} {adMetrics.currency} harcama ·{" "}
              {adMetrics.impressions} gösterim · {adMetrics.clicks} tıklama
            </Text>
          )}
        </>
      )}
      {status === "CONNECTED" && kind === "META" && (
        <>
          {action(
            "Facebook sayfalarını getir",
            () => void run(() => loadPages()),
          )}
          {pages?.items.map((item) => (
            <Text key={item.id}>
              {item.name}
              {item.instagramId ? " · Instagram hesabı bağlı" : ""}
            </Text>
          ))}
          {pages?.items.length === 0 && <Text>Sayfa bulunamadı.</Text>}
          {pages?.nextCursor &&
            action(
              "Daha fazla sayfa",
              () => void run(() => loadPages(pages.nextCursor ?? undefined)),
            )}
          {pages?.items.some(({ canPublish }) => canPublish) && (
            <ProviderPublish
              api={api}
              businessId={businessId}
              locations={pages.items.filter(({ canPublish }) => canPublish)}
              busy={busy}
              run={run}
            />
          )}
          {pages?.items.some((item) => item.canPublish && item.instagramId) && (
            <ProviderPublish
              api={api}
              businessId={businessId}
              locations={pages.items.filter(
                (item) => item.canPublish && !!item.instagramId,
              )}
              instagramAccounts={Object.fromEntries(
                pages.items.flatMap((item) =>
                  item.instagramId ? [[item.id, item.instagramId]] : [],
                ),
              )}
              busy={busy}
              run={run}
            />
          )}
          {pages?.items.some((item) => item.canPublish && item.instagramId) && (
            <ProviderPublish
              api={api}
              businessId={businessId}
              locations={pages.items.filter(
                (item) => item.canPublish && !!item.instagramId,
              )}
              instagramReel
              instagramAccounts={Object.fromEntries(
                pages.items.flatMap((item) =>
                  item.instagramId ? [[item.id, item.instagramId]] : [],
                ),
              )}
              busy={busy}
              run={run}
            />
          )}
        </>
      )}
      {status === "CONNECTED" && kind === "YOUTUBE" && (
        <>
          {action(
            "YouTube kanallarını getir",
            () => void run(() => loadYoutube()),
          )}
          {channels?.items.map((item) => (
            <View key={item.id}>
              {action(
                item.title + " videoları",
                () => void run(() => loadYoutube(item.id)),
              )}
            </View>
          ))}
          {channels?.nextPageToken &&
            action(
              "Daha fazla kanal",
              () =>
                void run(() =>
                  loadYoutube(undefined, channels.nextPageToken ?? undefined),
                ),
            )}
          {channels?.items.length === 0 && <Text>Kanal bulunamadı.</Text>}
          {videos?.items.map((item) => (
            <Text key={item.id}>{item.title}</Text>
          ))}
          {videos?.items.length === 0 && (
            <Text>Herkese açık video bulunamadı.</Text>
          )}
          {videos?.nextPageToken &&
            action(
              "Daha fazla video",
              () =>
                void run(() =>
                  loadYoutube(channelId, videos.nextPageToken ?? undefined),
                ),
            )}
          {!!channels?.items.length && (
            <ProviderPublish
              api={api}
              businessId={businessId}
              locations={channels.items.map(({ id, title }) => ({
                id,
                name: title,
              }))}
              youtube
              busy={busy}
              run={run}
            />
          )}
        </>
      )}
    </View>
  );
}
