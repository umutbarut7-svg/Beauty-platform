import { useState } from "react";
import { Button, Linking, TextInput, View } from "react-native";
import {
  businessGrowth,
  providerConnections,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, palette } from "./ui";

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
  const editable = !busy && !submitting && !status;
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">{label} yayın pilotu</Text>
      {!services && (
        <Button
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
        <Button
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
        <Button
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
            <Button
              key={item.id}
              title={item.id === locationId ? item.name + " ✓" : item.name}
              disabled={!editable}
              onPress={() => {
                setLocationId(item.id);
                setConfirm(false);
              }}
            />
          ))}
          <Text>Yayındaki ORZELL hizmeti</Text>
          {services.map((item) => (
            <Button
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
            (!confirm ? (
              <Button
                title="Yayını gözden geçir"
                onPress={() => setConfirm(true)}
              />
            ) : (
              <>
                <Text>
                  {location.name} · {service.name}. Onayladığınızda metin
                  {label} sağlayıcısına gönderilir.
                </Text>
                <Button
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
                      setSubmitting(true);
                      setConfirm(false);
                      const draft = { serviceId, summary, ...campaign };
                      if (youtube && videoAsset) {
                        await providerConnections.uploadApprovedYoutubeVideo(
                          api,
                          businessId,
                          locationId,
                          { ...draft, ...videoAsset, title },
                          key,
                        );
                        setStatus("ACCEPTED");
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
                <Button title="Vazgeç" onPress={() => setConfirm(false)} />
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
        <Button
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
