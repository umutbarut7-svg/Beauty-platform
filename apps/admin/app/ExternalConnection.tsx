"use client";

import { TiktokDirect } from "./TiktokDirect";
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
  const [url, setUrl] = useState("");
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
  const action = (label: string, onClick: () => void) => (
    <button type="button" disabled={busy} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <section aria-label={title + " hesap yetkisi"}>
      <h4>{title} hesap yetkisi</h4>
      {status && <p>{provider.googleConnectionLabels[status]}</p>}
      {action("Yetkiyi kontrol et", () => void run(refresh))}

      {status === "DISCONNECTED" &&
        action(
          "Yetkilendirmeyi hazırla",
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
          {title} yetkilendirmesini aç
        </a>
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
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setGoogleAdAccounts(
                  await provider.readGoogleAdAccounts(api, businessId),
                );
              })
            }
          >
            Erişilebilir Google Ads hesaplarını getir
          </button>
          {googleAdAccounts &&
            (googleAdAccounts.length > 0 ? (
              <ul>
                {googleAdAccounts.map(({ id }) => (
                  <li key={id}>{id}</li>
                ))}
              </ul>
            ) : (
              <p>Doğrudan erişilebilen hesap yok.</p>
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
          {tiktokProfile && <p>{tiktokProfile}</p>}
          {action(
            "Herkese açık TikTok videolarını getir",
            () => void run(() => loadTiktokVideos()),
          )}
          {tiktokVideos?.items.map((item) => (
            <p key={item.id}>{item.title}</p>
          ))}
          {tiktokVideos?.items.length === 0 && <p>Video bulunamadı.</p>}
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
            <div key={item.id}>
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
            </div>
          ))}
          {adAccounts?.nextCursor &&
            action(
              "Daha fazla reklam hesabı",
              () =>
                void run(() =>
                  loadAdAccounts(adAccounts.nextCursor ?? undefined),
                ),
            )}
          {adAccounts?.items.length === 0 && <p>Reklam hesabı bulunamadı.</p>}
          {adMetrics === null && <p>{adName} · Son 7 güne ait ölçüm yok.</p>}
          {adMetrics && (
            <p>
              {adName} · {adMetrics.startDate} – {adMetrics.endDate} ·{" "}
              {adMetrics.spend} {adMetrics.currency} harcama ·{" "}
              {adMetrics.impressions} gösterim · {adMetrics.clicks} tıklama
            </p>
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
            <p key={item.id}>
              {item.name}
              {item.instagramId ? " · Instagram hesabı bağlı" : ""}
            </p>
          ))}
          {pages?.items.length === 0 && <p>Sayfa bulunamadı.</p>}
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
            <div key={item.id}>
              {action(
                item.title + " videoları",
                () => void run(() => loadYoutube(item.id)),
              )}
            </div>
          ))}
          {channels?.nextPageToken &&
            action(
              "Daha fazla kanal",
              () =>
                void run(() =>
                  loadYoutube(undefined, channels.nextPageToken ?? undefined),
                ),
            )}
          {channels?.items.length === 0 && <p>Kanal bulunamadı.</p>}
          {videos?.items.map((item) => (
            <p key={item.id}>{item.title}</p>
          ))}
          {videos?.items.length === 0 && <p>Herkese açık video bulunamadı.</p>}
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
    </section>
  );
}
