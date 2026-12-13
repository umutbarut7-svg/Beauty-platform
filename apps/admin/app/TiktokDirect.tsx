"use client";

import { useEffect, useRef, useState } from "react";
import {
  providerConnections as connections,
  tiktokDirect as direct,
  type MvpApiClient,
} from "@beauty-platform/types";

export function TiktokDirect({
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
  const [connection, setConnection] =
    useState<Awaited<ReturnType<typeof connections.readProviderConnection>>>();
  const [draft, setDraft] = useState<direct.ExportDraft>();
  const [options, setOptions] = useState(direct.initialOptions);
  const [previewed, setPreviewed] = useState(false);
  const [key, setKey] = useState("");
  const [status, setStatus] = useState<direct.ExportStatus>();
  const [pollError, setPollError] = useState(false);
  const publishing = useRef(false);

  useEffect(() => {
    if (!key || status === "PUBLISH_COMPLETE" || status === "FAILED") return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const updated = await direct.readStatus(api, businessId, key);
        if (!active) return;
        setStatus(updated);
        setPollError(false);
        if (updated === "PUBLISH_COMPLETE" || updated === "FAILED") return;
      } catch {
        if (!active) return;
        setPollError(true);
      }
      timer = setTimeout(() => void poll(), 15000);
    }
    timer = setTimeout(() => void poll(), 15000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, businessId, key, status]);

  const update = (next: Partial<direct.ExportOptions>) =>
    setOptions((old) => ({ ...old, approved: false, ...next }));
  const toggle = (
    label: string,
    field:
      | "allowComment"
      | "allowDuet"
      | "allowStitch"
      | "ownBrand"
      | "brandedContent"
      | "aiGenerated"
      | "approved",
    disabled = false,
  ) => (
    <label>
      <input
        type="checkbox"
        checked={options[field]}
        disabled={busy || disabled}
        onChange={(event) =>
          update({
            [field]: event.currentTarget.checked,
            ...(field === "brandedContent"
              ? { acceptedDeclaration: false }
              : {}),
          })
        }
      />
      {label}
    </label>
  );
  const button = (
    label: string,
    task: () => Promise<void>,
    disabled = false,
  ) => (
    <button
      type="button"
      disabled={busy || disabled}
      onClick={() => void run(task)}
    >
      {label}
    </button>
  );
  const finished = status === "PUBLISH_COMPLETE" || status === "FAILED";
  async function restart() {
    const nextDraft = await direct.readDraft(api, businessId);
    publishing.current = false;
    setKey("");
    setStatus(undefined);
    setPollError(false);
    setPreviewed(false);
    setOptions(direct.initialOptions);
    setDraft(nextDraft);
  }
  const brandedOptions =
    !options.privacy ||
    options.privacy === "PUBLIC_TO_EVERYONE" ||
    options.privacy === "MUTUAL_FOLLOW_FRIENDS";
  return (
    <section aria-label="TikTok doğrudan yayın">
      <h4>TikTok doğrudan yayın</h4>
      {!key &&
        button("Doğrudan yayın yetkisini kontrol et", async () => {
          setConnection(
            await connections.readProviderConnection(
              api,
              businessId,
              "TIKTOK_DIRECT",
            ),
          );
        })}
      {connection === "UNCONFIGURED" && (
        <p>Doğrudan yayın pilot yapılandırması bekleniyor.</p>
      )}
      {connection === "DISCONNECTED" &&
        button("TikTok doğrudan yayın yetkisi ver", async () => {
          window.location.assign(
            await connections.authorizeProviderConnection(
              api,
              businessId,
              "TIKTOK_DIRECT",
            ),
          );
        })}
      {connection === "CONNECTED" && !key && (
        <>
          {button("Yayın yetkisini kaldır", async () => {
            await connections.disconnectProviderConnection(
              api,
              businessId,
              "TIKTOK_DIRECT",
            );
            setConnection("DISCONNECTED");
            setDraft(undefined);
            setOptions(direct.initialOptions);
            setPreviewed(false);
          })}
          {button("Videoyu ve yayın seçeneklerini getir", async () => {
            setDraft(await direct.readDraft(api, businessId));
            setOptions(direct.initialOptions);
            setPreviewed(false);
          })}
        </>
      )}
      {draft && !key && (
        <fieldset disabled={busy}>
          <legend>TikTok paylaşım önizlemesi</legend>
          <p>Yayın hesabı · {draft.displayName}</p>
          <video
            key={draft.reviewId}
            src={draft.videoUrl}
            controls
            preload="metadata"
            playsInline
            aria-label="TikTok’a gönderilecek video"
            onPlay={() => setPreviewed(true)}
          />
          <p>{draft.durationSeconds} saniye</p>
          <label>
            Başlık ve etiketler
            <input
              value={options.title}
              maxLength={2200}
              onChange={(event) => update({ title: event.currentTarget.value })}
            />
          </label>
          <label>
            Görünürlük
            <select
              value={options.privacy}
              onChange={(event) => {
                const next = event.currentTarget.value;
                if (direct.isPrivacy(next)) update({ privacy: next });
              }}
            >
              <option value="" disabled>
                Görünürlüğü seçin
              </option>
              {draft.privacyOptions.map((value) => (
                <option
                  key={value}
                  value={value}
                  disabled={
                    options.brandedContent &&
                    value !== "PUBLIC_TO_EVERYONE" &&
                    value !== "MUTUAL_FOLLOW_FRIENDS"
                  }
                >
                  {direct.privacyLabels[value]}
                </option>
              ))}
            </select>
          </label>
          {toggle("Yorumlara izin ver", "allowComment", draft.commentDisabled)}
          {toggle("Düete izin ver", "allowDuet", draft.duetDisabled)}
          {toggle(
            "Ekleme (Stitch) özelliğine izin ver",
            "allowStitch",
            draft.stitchDisabled,
          )}
          {toggle("Video yapay zekâ ile üretildi", "aiGenerated")}
          <label>
            <input
              type="checkbox"
              checked={options.commercial}
              onChange={(event) =>
                update({
                  commercial: event.currentTarget.checked,
                  ownBrand: false,
                  brandedContent: false,
                  acceptedDeclaration: false,
                })
              }
            />
            Ticari içerik açıklaması
          </label>
          {options.commercial && (
            <>
              {toggle("Kendi markamı tanıtıyorum", "ownBrand")}
              {toggle(
                "Başka bir marka veya üçüncü tarafı tanıtıyorum",
                "brandedContent",
                !brandedOptions,
              )}
              {!brandedOptions && (
                <p>
                  Markalı içerik için görünürlüğü herkese açık veya arkadaşlar
                  olarak seçin.
                </p>
              )}
              <p>
                {options.brandedContent
                  ? "Video, ücretli ortaklık olarak etiketlenecek."
                  : options.ownBrand
                    ? "Video, tanıtım içeriği olarak etiketlenecek."
                    : "Kendi markanızı, üçüncü bir tarafı veya her ikisini seçin."}
              </p>
            </>
          )}
          <label>
            <input
              type="checkbox"
              checked={options.acceptedDeclaration}
              onChange={(event) =>
                update({ acceptedDeclaration: event.currentTarget.checked })
              }
            />
            TikTok’un{" "}
            {options.brandedContent && (
              <>
                <a href={direct.brandedPolicy} target="_blank" rel="noreferrer">
                  Markalı İçerik Politikası
                </a>{" "}
                ve{" "}
              </>
            )}
            <a href={direct.musicPolicy} target="_blank" rel="noreferrer">
              Müzik Kullanımı Onayı
            </a>{" "}
            şartlarını kabul ediyorum.
          </label>
          {toggle(
            "Önizlenen videonun seçili TikTok hesabına gönderilmesini onaylıyorum",
            "approved",
            !previewed,
          )}
          <p>
            Yayın TikTok’ta işlendikten sonra profilinizde görünebilir. Bu
            birkaç dakika sürebilir.
          </p>
          {button(
            "TikTok’a gönder",
            async () => {
              if (publishing.current) return;
              publishing.current = true;
              const receiptKey = globalThis.crypto.randomUUID();
              setKey(receiptKey);
              setStatus(await direct.submit(api, draft, options, receiptKey));
            },
            !previewed || !direct.canPublish(draft, options),
          )}
        </fieldset>
      )}
      {key && (
        <p role="status">
          {status === "PUBLISH_COMPLETE"
            ? "TikTok yayını tamamladı."
            : status === "FAILED"
              ? "TikTok yayının başarısız olduğunu bildirdi."
              : pollError
                ? "Yayın durumu doğrulanamadı. Durum tekrar sorgulanacak."
                : "TikTok yayın durumu bekleniyor."}
        </p>
      )}
      {finished && button("Yeni yayın incelemesi başlat", restart)}
    </section>
  );
}
