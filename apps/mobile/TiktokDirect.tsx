import { ActionButton } from "./ActionButton";
import { randomUUID } from "expo-crypto";
import { Linking, Switch, TextInput, View } from "react-native";
import { AppText as Text } from "./ui";
import TiktokDirectPreview from "./TiktokDirectPreview";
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
    <View>
      <Text>{label}</Text>
      <Switch
        accessibilityLabel={label}
        value={options[field]}
        disabled={busy || disabled}
        onValueChange={(checked) =>
          update({
            [field]: checked,
            ...(field === "brandedContent"
              ? { acceptedDeclaration: false }
              : {}),
          })
        }
      />
    </View>
  );
  const button = (
    label: string,
    task: () => Promise<void>,
    disabled = false,
  ) => (
    <ActionButton
      title={label}
      disabled={busy || disabled}
      onPress={() => void run(task)}
    />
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
  const commercialLabel = "Ticari içerik açıklaması";
  const declarationLabel = options.brandedContent
    ? "TikTok’un Markalı İçerik Politikası ve Müzik Kullanımı Onayı şartlarını kabul ediyorum."
    : "TikTok’un Müzik Kullanımı Onayı şartlarını kabul ediyorum.";
  return (
    <View>
      <Text accessibilityRole="header">TikTok doğrudan yayın</Text>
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
        <Text>Doğrudan yayın pilot yapılandırması bekleniyor.</Text>
      )}
      {connection === "DISCONNECTED" &&
        button("TikTok doğrudan yayın yetkisi ver", async () => {
          await Linking.openURL(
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
        <View>
          <Text accessibilityRole="header">TikTok paylaşım önizlemesi</Text>
          <Text>Yayın hesabı · {draft.displayName}</Text>
          <TiktokDirectPreview
            key={draft.reviewId}
            url={draft.videoUrl}
            busy={busy}
            run={run}
            onReview={(reviewed) => {
              setPreviewed(reviewed);
              if (!reviewed) update({ approved: false });
            }}
          />
          <Text>{draft.durationSeconds} saniye</Text>
          <Text>Başlık ve etiketler</Text>
          <TextInput
            accessibilityLabel="Başlık ve etiketler"
            value={options.title}
            maxLength={2200}
            editable={!busy}
            onChangeText={(title) => update({ title })}
          />
          <Text>Görünürlüğü seçin</Text>
          <View accessibilityRole="radiogroup">
            {draft.privacyOptions.map((value) => {
              const selected = options.privacy === value;
              const disabled =
                busy ||
                (options.brandedContent &&
                  value !== "PUBLIC_TO_EVERYONE" &&
                  value !== "MUTUAL_FOLLOW_FRIENDS");
              return (
                <Text
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled }}
                  onPress={() => {
                    if (!disabled) update({ privacy: value });
                  }}
                >
                  {selected ? "● " : "○ "}
                  {direct.privacyLabels[value]}
                </Text>
              );
            })}
          </View>
          {toggle("Yorumlara izin ver", "allowComment", draft.commentDisabled)}
          {toggle("Düete izin ver", "allowDuet", draft.duetDisabled)}
          {toggle(
            "Ekleme (Stitch) özelliğine izin ver",
            "allowStitch",
            draft.stitchDisabled,
          )}
          {toggle("Video yapay zekâ ile üretildi", "aiGenerated")}
          <Text>{commercialLabel}</Text>
          <Switch
            accessibilityLabel={commercialLabel}
            value={options.commercial}
            disabled={busy}
            onValueChange={(commercial) =>
              update({
                commercial,
                ownBrand: false,
                brandedContent: false,
                acceptedDeclaration: false,
              })
            }
          />
          {options.commercial && (
            <>
              {toggle("Kendi markamı tanıtıyorum", "ownBrand")}
              {toggle(
                "Başka bir marka veya üçüncü tarafı tanıtıyorum",
                "brandedContent",
                !brandedOptions,
              )}
              {!brandedOptions && (
                <Text>
                  Markalı içerik için görünürlüğü herkese açık veya arkadaşlar
                  olarak seçin.
                </Text>
              )}
              <Text>
                {options.brandedContent
                  ? "Video, ücretli ortaklık olarak etiketlenecek."
                  : options.ownBrand
                    ? "Video, tanıtım içeriği olarak etiketlenecek."
                    : "Kendi markanızı, üçüncü bir tarafı veya her ikisini seçin."}
              </Text>
            </>
          )}
          {options.brandedContent &&
            button("Markalı İçerik Politikası", async () => {
              await Linking.openURL(direct.brandedPolicy);
            })}
          {button("Müzik Kullanımı Onayı", async () => {
            await Linking.openURL(direct.musicPolicy);
          })}
          <Text>{declarationLabel}</Text>
          <Switch
            accessibilityLabel={declarationLabel}
            value={options.acceptedDeclaration}
            disabled={busy}
            onValueChange={(acceptedDeclaration) =>
              update({ acceptedDeclaration })
            }
          />
          {toggle(
            "Önizlenen videonun seçili TikTok hesabına gönderilmesini onaylıyorum",
            "approved",
            !previewed,
          )}
          <Text>
            Yayın TikTok’ta işlendikten sonra profilinizde görünebilir. Bu
            birkaç dakika sürebilir.
          </Text>
          {button(
            "TikTok’a gönder",
            async () => {
              if (publishing.current) return;
              publishing.current = true;
              const receiptKey = randomUUID();
              setKey(receiptKey);
              setStatus(await direct.submit(api, draft, options, receiptKey));
            },
            !previewed || !direct.canPublish(draft, options),
          )}
        </View>
      )}
      {key && (
        <Text accessibilityLiveRegion="polite">
          {status === "PUBLISH_COMPLETE"
            ? "TikTok yayını tamamladı."
            : status === "FAILED"
              ? "TikTok yayının başarısız olduğunu bildirdi."
              : pollError
                ? "Yayın durumu doğrulanamadı. Durum tekrar sorgulanacak."
                : "TikTok yayın durumu bekleniyor."}
        </Text>
      )}
      {finished && button("Yeni yayın incelemesi başlat", restart)}
    </View>
  );
}
