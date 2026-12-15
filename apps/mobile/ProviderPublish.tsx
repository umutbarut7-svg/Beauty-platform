import { ActionButton } from "./ActionButton";
import { useRef, useState } from "react";
import { Linking, TextInput, View } from "react-native";
import {
  businessGrowth,
  providerConnections,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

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
  const palette = useOrzellPalette();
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
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">{label} yayın pilotu</Text>
      {!services && (
        <ActionButton
          title="Yayın taslağı hazırla"
          disabled={busy}
          onPress={() =>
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
        />
      )}
      {instagramAccounts && instagramAsset && (
        <ActionButton
          title={
            instagramReel
              ? "Onaylı pilot Reels videosunu aç"
              : "Onaylı pilot görselini aç"
          }
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await Linking.openURL(instagramAsset);
            })
          }
        />
      )}
      {youtube && videoAsset && (
        <ActionButton
          title="Onaylı pilot videoyu aç"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await Linking.openURL(videoAsset.videoUrl);
            })
          }
        />
      )}
      {services && (
        <>
          <Text>{label} hedefi</Text>
          {locations.map((item) => (
            <ActionButton
              key={item.id}
              title={item.id === locationId ? item.name + " ✓" : item.name}
              disabled={!editable}
              onPress={() => {
                setLocationId(item.id);
                setYoutubePrivacy("private");
                setConfirm(false);
              }}
            />
          ))}
          <Text>Yayındaki ORZELL hizmeti</Text>
          {services.map((item) => (
            <ActionButton
              key={item.id}
              title={item.id === serviceId ? item.name + " ✓" : item.name}
              disabled={!editable}
              onPress={() => {
                setServiceId(item.id);
                setConfirm(false);
              }}
            />
          ))}
          <TextInput
            accessibilityLabel="Yayın metni"
            placeholder="Yayın metni"
            placeholderTextColor={palette.muted}
            style={{ color: palette.text, backgroundColor: palette.field }}
            multiline
            editable={editable}
            value={summary}
            maxLength={1500}
            onChangeText={(value) => {
              setSummary(value);
              setConfirm(false);
            }}
          />
          {youtube && (
            <TextInput
              accessibilityLabel="Video başlığı"
              placeholder="Video başlığı"
              placeholderTextColor={palette.muted}
              value={title}
              maxLength={100}
              editable={editable}
              onChangeText={(value) => {
                setTitle(value);
                setConfirm(false);
              }}
            />
          )}
          {youtube && videoAsset && (
            <View accessibilityRole="radiogroup">
              <Text>Video görünürlüğü</Text>
              {providerConnections.youtubePrivacyValues.map((value) => {
                const selected = selectedYoutubePrivacy === value;
                const disabled =
                  !editable ||
                  (value !== "private" &&
                    videoAsset.auditedChannel !== locationId);
                return (
                  <Text
                    key={value}
                    accessibilityRole="radio"
                    accessibilityState={{ selected, disabled }}
                    onPress={() => {
                      if (disabled) return;
                      setYoutubePrivacy(value);
                      setConfirm(false);
                    }}
                  >
                    {selected ? "● " : "○ "}
                    {providerConnections.youtubePrivacyLabels[value]}
                  </Text>
                );
              })}
            </View>
          )}
          {!instagramAccounts && (
            <TextInput
              accessibilityLabel="Kampanya bağlantısı"
              placeholder="Kampanya bağlantısı (isteğe bağlı)"
              placeholderTextColor={palette.muted}
              style={{ color: palette.text, backgroundColor: palette.field }}
              autoCapitalize="none"
              autoCorrect={false}
              editable={editable}
              maxLength={2048}
              value={campaignUrl}
              onChangeText={(value) => {
                setCampaignUrl(value);
                setConfirm(false);
              }}
            />
          )}
          {editable &&
            location &&
            service &&
            !!summary.trim() &&
            (!youtube || (!!title.trim() && !!videoAsset)) &&
            (!confirm ? (
              <ActionButton
                title="Yayını gözden geçir"
                onPress={() => setConfirm(true)}
              />
            ) : (
              <>
                {!!youtube && (
                  <Text>
                    YouTube hesabı · {location.name}. Onaylanan görünürlük ·{" "}
                    {
                      providerConnections.youtubePrivacyLabels[
                        selectedYoutubePrivacy
                      ]
                    }
                    .
                  </Text>
                )}
                <Text>
                  {location.name} · {service.name}. Onayladığınızda metin
                  {label} sağlayıcısına gönderilir.
                </Text>
                <ActionButton
                  title="Göndermeyi onayla"
                  onPress={() =>
                    void run(async () => {
                      const key = `mobile-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                      const campaign = providerConnections.googleCampaignFields(
                        campaignUrl,
                        process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN,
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
                />
                <ActionButton
                  title="Vazgeç"
                  onPress={() => setConfirm(false)}
                />
              </>
            ))}
        </>
      )}
      {submitting && !busy && (
        <Text accessibilityRole="alert">
          Yayın sonucu doğrulanamadı. Yeni bir gönderim yapmadan önce {label}
          hesabınızı kontrol edin.
        </Text>
      )}
      {instagramKey && status === "PROCESSING" && (
        <ActionButton
          title="Hazırsa onaylı yayını tamamla"
          disabled={busy || submitting}
          onPress={() =>
            void run(async () => {
              setSubmitting(true);
              try {
                await checkInstagram(instagramKey);
              } finally {
                setSubmitting(false);
              }
            })
          }
        />
      )}
      {youtubeReceipt && (
        <View>
          <Text accessibilityLiveRegion="polite">
            {
              providerConnections.youtubeUploadLabels[
                youtubeReceipt.result.state
              ]
            }
          </Text>
          <ActionButton
            title="YouTube durumunu yenile"
            disabled={busy}
            onPress={() =>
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
          />
        </View>
      )}
      {status && (
        <Text accessibilityLiveRegion="polite">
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
        </Text>
      )}
    </View>
  );
}
