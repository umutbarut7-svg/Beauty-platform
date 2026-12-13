"use client";

import { useRef, useState } from "react";
import {
  businessGrowth,
  providerConnections,
  type MvpApiClient,
} from "@beauty-platform/types";

export function ProviderPublish({
  api,
  businessId,
  accountId,
  instagramAccounts,
  instagramReel = false,
  youtube,
  locations,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  accountId?: string;
  youtube?: boolean;
  instagramReel?: boolean;
  instagramAccounts?: Readonly<Record<string, string>>;
  locations: { id: string; name: string }[];
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof businessGrowth.readShareCandidates>>>();
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [summary, setSummary] = useState("");
  const [campaignUrl, setCampaignUrl] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<
    "LIVE" | "PROCESSING" | "REJECTED" | "ACCEPTED"
  >();
  const [instagramAsset, setInstagramAsset] = useState("");
  const [instagramKey, setInstagramKey] = useState("");
  const [title, setTitle] = useState("");
  const [videoAsset, setVideoAsset] =
    useState<
      Awaited<ReturnType<typeof providerConnections.readYoutubeUploadDraft>>
    >();
  const youtubeDispatched = useRef(false);
  const [youtubePrivacy, setYoutubePrivacy] =
    useState<providerConnections.YoutubePrivacy>("private");
  const [youtubeReceipt, setYoutubeReceipt] = useState<{
    key: string;
    channelId: string;
    result: providerConnections.YoutubeUploadStatus;
  }>();
  const selectedYoutubePrivacy =
    videoAsset?.auditedChannel === locationId ? youtubePrivacy : "private";
  const label = youtube
    ? "YouTube"
    : instagramAccounts
      ? instagramReel
        ? "Instagram Reels"
        : "Instagram"
      : accountId
        ? "Google"
        : "Facebook";
  const instagramId = instagramAccounts?.[locationId];
  async function checkInstagram(key: string) {
    if (!instagramId || !instagramAsset)
      throw new Error("Instagram draft unavailable");
    setStatus(
      await providerConnections.publishApprovedInstagramPost(
        api,
        businessId,
        locationId,
        instagramId,
        instagramAsset,
        { serviceId, summary },
        key,
        instagramReel,
      ),
    );
  }
  const location = locations.find(({ id }) => id === locationId);
  const service = services?.find(({ id }) => id === serviceId);
  const editable = !youtubeReceipt && !busy && !submitting && !status;
  return (
    <section aria-label={label + " yayın pilotu"}>
      <h5>{label} yayın pilotu</h5>
      {!services && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const next = await businessGrowth.readShareCandidates(
                api,
                businessId,
              );
              if (instagramAccounts)
                setInstagramAsset(
                  await (instagramReel
                    ? providerConnections.readInstagramReelDraft(
                        api,
                        businessId,
                      )
                    : providerConnections.readInstagramDraft(api, businessId)),
                );
              if (youtube)
                setVideoAsset(
                  await providerConnections.readYoutubeUploadDraft(
                    api,
                    businessId,
                  ),
                );
              setServices(next);
            })
          }
        >
          Yayın taslağı hazırla
        </button>
      )}
      {instagramAccounts && instagramAsset && (
        <a href={instagramAsset} target="_blank" rel="noopener noreferrer">
          {instagramReel
            ? "Onaylı pilot Reels videosunu aç"
            : "Onaylı pilot görselini aç"}
        </a>
      )}
      {youtube && videoAsset && (
        <a href={videoAsset.videoUrl} target="_blank" rel="noopener noreferrer">
          Onaylı pilot videoyu aç
        </a>
      )}
      {services && (
        <>
          <label>
            {label} hedefi{" "}
            <select
              disabled={!editable}
              value={locationId}
              onChange={(e) => {
                setLocationId(e.target.value);
                setYoutubePrivacy("private");
                setConfirm(false);
              }}
            >
              <option value="">Konum seç</option>
              {locations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Yayındaki ORZELL hizmeti{" "}
            <select
              disabled={!editable}
              value={serviceId}
              onChange={(e) => {
                setServiceId(e.target.value);
                setConfirm(false);
              }}
            >
              <option value="">Hizmet seç</option>
              {services.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Yayın metni{" "}
            <textarea
              disabled={!editable}
              value={summary}
              maxLength={1500}
              onChange={(e) => {
                setSummary(e.target.value);
                setConfirm(false);
              }}
            />
          </label>
          {youtube && (
            <label>
              Video başlığı{" "}
              <input
                disabled={!editable}
                value={title}
                maxLength={100}
                onChange={(e) => {
                  setTitle(e.target.value);
                  setConfirm(false);
                }}
              />
            </label>
          )}
          {youtube && videoAsset && (
            <label>
              Video görünürlüğü
              <select
                value={selectedYoutubePrivacy}
                disabled={!editable}
                onChange={(event) => {
                  if (
                    !providerConnections.isYoutubePrivacy(
                      event.currentTarget.value,
                    )
                  )
                    return;
                  setYoutubePrivacy(event.currentTarget.value);
                  setConfirm(false);
                }}
              >
                {providerConnections.youtubePrivacyValues.map((value) => (
                  <option
                    key={value}
                    value={value}
                    disabled={
                      value !== "private" &&
                      videoAsset.auditedChannel !== locationId
                    }
                  >
                    {providerConnections.youtubePrivacyLabels[value]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!instagramAccounts && (
            <label>
              Kampanya bağlantısı (isteğe bağlı)
              <input
                type="url"
                disabled={!editable}
                value={campaignUrl}
                maxLength={2048}
                onChange={(e) => {
                  setCampaignUrl(e.target.value);
                  setConfirm(false);
                }}
              />
            </label>
          )}
          {editable &&
            location &&
            service &&
            summary.trim() &&
            (!youtube || (!!title.trim() && !!videoAsset)) &&
            (!instagramAccounts ||
              (!campaignUrl && !!instagramId && !!instagramAsset)) &&
            (!confirm ? (
              <button type="button" onClick={() => setConfirm(true)}>
                Yayını gözden geçir
              </button>
            ) : (
              <>
                {!!youtube && (
                  <p>
                    YouTube hesabı · {location.name}. Onaylanan görünürlük ·{" "}
                    {
                      providerConnections.youtubePrivacyLabels[
                        selectedYoutubePrivacy
                      ]
                    }
                    .
                  </p>
                )}
                <p>
                  {location.name} · {service.name}. Onayladığınızda metin
                  {label} sağlayıcısına gönderilir.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      const key = globalThis.crypto.randomUUID();
                      const campaign = providerConnections.googleCampaignFields(
                        campaignUrl,
                        process.env.NEXT_PUBLIC_ORZELL_SHARE_ORIGIN,
                        businessId,
                        serviceId,
                      );
                      if (youtube && youtubeDispatched.current) return;
                      setSubmitting(true);
                      setConfirm(false);
                      const draft = { serviceId, summary, ...campaign };
                      if (youtube && videoAsset) {
                        youtubeDispatched.current = true;
                        const result =
                          await providerConnections.publishYoutubeVideo(
                            api,
                            businessId,
                            locationId,
                            {
                              ...draft,
                              videoUrl: videoAsset.videoUrl,
                              assetSha256: videoAsset.assetSha256,
                              title,
                            },
                            key,
                            selectedYoutubePrivacy,
                          );
                        setYoutubeReceipt({
                          key,
                          channelId: locationId,
                          result,
                        });
                      } else if (instagramAccounts) {
                        setInstagramKey(key);
                        await checkInstagram(key);
                      } else if (accountId) {
                        setStatus(
                          await providerConnections.publishApprovedGooglePost(
                            api,
                            businessId,
                            { accountId, locationId, ...draft },
                            key,
                          ),
                        );
                      } else {
                        await providerConnections.publishApprovedMetaPost(
                          api,
                          businessId,
                          locationId,
                          draft,
                          key,
                        );
                        setStatus("ACCEPTED");
                      }
                      setSubmitting(false);
                    })
                  }
                >
                  Göndermeyi onayla
                </button>
                <button type="button" onClick={() => setConfirm(false)}>
                  Vazgeç
                </button>
              </>
            ))}
        </>
      )}
      {submitting && !busy && (
        <p role="alert">
          Yayın sonucu doğrulanamadı. Yeni bir gönderim yapmadan önce {label}
          hesabınızı kontrol edin.
        </p>
      )}
      {instagramKey && status === "PROCESSING" && (
        <button
          type="button"
          disabled={busy || submitting}
          onClick={() =>
            void run(async () => {
              setSubmitting(true);
              try {
                await checkInstagram(instagramKey);
              } finally {
                setSubmitting(false);
              }
            })
          }
        >
          Hazırsa onaylı yayını tamamla
        </button>
      )}
      {youtubeReceipt && (
        <>
          <p role="status">
            {
              providerConnections.youtubeUploadLabels[
                youtubeReceipt.result.state
              ]
            }
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const result =
                  await providerConnections.readYoutubeUploadStatus(
                    api,
                    businessId,
                    youtubeReceipt.key,
                    youtubeReceipt.channelId,
                    youtubeReceipt.result,
                  );
                setYoutubeReceipt({ ...youtubeReceipt, result });
              })
            }
          >
            YouTube durumunu yenile
          </button>
        </>
      )}
      {status && (
        <p role="status">
          {label} durumu ·{" "}
          {status === "LIVE"
            ? "Yayında"
            : status === "PROCESSING"
              ? "İşleniyor"
              : status === "ACCEPTED"
                ? youtube
                  ? "Özel video yüklemesi kabul edildi"
                  : "Gönderim kaydı alındı"
                : "Reddedildi"}
        </p>
      )}
    </section>
  );
}
