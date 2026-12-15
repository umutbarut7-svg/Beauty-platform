import { useState } from "react";
import { Platform, Pressable, Share, TextInput, View } from "react-native";
import {
  campaignLinks as campaign,
  businessGrowth as growth,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function CampaignLinks({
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
  const palette = useOrzellPalette();
  const origin = process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN;
  const [options, setOptions] =
    useState<Awaited<ReturnType<typeof campaign.readCampaignOptions>>>();
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof growth.readShareCandidates>>>();
  const [campaignId, setCampaignId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [issued, setIssued] =
    useState<Awaited<ReturnType<typeof campaign.issueCampaignLink>>>();
  const [summary, setSummary] =
    useState<Awaited<ReturnType<typeof campaign.readCampaignSummary>>>();
  const [confirmation, setConfirmation] = useState<"ISSUE" | "REVOKE">();
  const [uncertain, setUncertain] = useState(false);
  const selected = options?.find(({ id }) => id === campaignId);
  const eligible = !!selected && !!services?.some(({ id }) => id === serviceId);

  const action = (
    label: string,
    onPress: () => void,
    key = label,
    checked?: boolean,
  ) => (
    <Pressable
      key={key}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, selected: checked }}
      disabled={busy}
      onPress={onPress}
      style={{ paddingVertical: 8 }}
    >
      <Text style={{ color: palette.lavender }}>
        {checked ? "✓ " : ""}
        {label}
      </Text>
    </Pressable>
  );

  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Kampanya bağlantıları</Text>
      {action(
        "İzinli randevu ölçümünü yükle",
        () =>
          void run(async () => {
            setSummary(undefined);
            setSummary(await campaign.readCampaignSummary(api, businessId));
          }),
      )}
      {summary && (
        <Text>
          Son 30 gün · {summary.linked} izinli kayıt · {summary.completed}{" "}
          tamamlanan randevu
          {summary.returning !== null &&
            ` · ${summary.returning} geri dönen müşteri randevusu`}
        </Text>
      )}
      {summary?.revenue && (
        <View style={{ gap: 6 }}>
          <Text accessibilityRole="header">
            İzinli tamamlanan randevuların tahsilatı
          </Text>
          {!summary.revenue.items.length && <Text>Kayıtlı tahsilat yok.</Text>}
          {summary.revenue.items.map((row) => (
            <View key={`${row.campaignId}:${row.currency}`}>
              <Text>
                {row.campaignName} · {row.currency}
              </Text>
              <Text>
                Tahsilat {formatMinorUnits(row.collectedMinor, row.currency)} ·
                İade {formatMinorUnits(row.refundedMinor, row.currency)}
              </Text>
              <Text>
                İade sonrası {formatMinorUnits(row.netMinor, row.currency)}
              </Text>
            </View>
          ))}
          {summary.revenue.truncated && (
            <Text>İlk 100 kampanya ve para birimi satırı gösteriliyor.</Text>
          )}
        </View>
      )}
      {origin && !issued && !uncertain && (
        <>
          {action(
            "Aktif kampanya ve hizmetleri yükle",
            () =>
              void run(async () => {
                const [nextOptions, nextServices] = await Promise.all([
                  campaign.readCampaignOptions(api, businessId),
                  growth.readShareCandidates(api, businessId),
                ]);
                setConfirmation(undefined);
                setCampaignId("");
                setServiceId("");
                setOptions(nextOptions);
                setServices(nextServices);
              }),
          )}
          {options && services && (
            <>
              <Text>Kampanya seç</Text>
              {options.length === 0 && <Text>Aktif kampanya bulunamadı.</Text>}
              {options.map((item) =>
                action(
                  item.name,
                  () => {
                    setCampaignId(item.id);
                    setConfirmation(undefined);
                  },
                  item.id,
                  item.id === campaignId,
                ),
              )}
              <Text>Hizmet seç</Text>
              {services.length === 0 && (
                <Text>Paylaşılabilir hizmet bulunamadı.</Text>
              )}
              {services.map((item) =>
                action(
                  item.name,
                  () => {
                    setServiceId(item.id);
                    setConfirmation(undefined);
                  },
                  item.id,
                  item.id === serviceId,
                ),
              )}
              {eligible &&
                confirmation !== "ISSUE" &&
                action("Bağlantı oluştur", () => setConfirmation("ISSUE"))}
              {eligible && selected && confirmation === "ISSUE" && (
                <>
                  <Text>
                    En fazla 7 gün geçerli herkese açık bağlantı oluşturulsun
                    mu?
                  </Text>
                  {action(
                    "Oluşturmayı onayla",
                    () =>
                      void run(async () => {
                        const expires = campaign.campaignLinkExpiry(
                          selected.endsAt,
                        );
                        setConfirmation(undefined);
                        setUncertain(true);
                        const receipt = await campaign.issueCampaignLink(
                          api,
                          businessId,
                          campaignId,
                          serviceId,
                          expires,
                          origin,
                        );
                        setIssued(receipt);
                        setUncertain(false);
                      }),
                  )}
                  {action("Vazgeç", () => setConfirmation(undefined))}
                </>
              )}
            </>
          )}
        </>
      )}
      {uncertain && (
        <Text accessibilityRole="alert">
          Bağlantı sonucu doğrulanamadı. Yeni bağlantı oluşturmadan önce
          yöneticiyle kontrol edin.
        </Text>
      )}
      {issued && (
        <>
          <Text>
            Geçerlilik · {new Date(issued.expiresAt).toLocaleString("tr-TR")}
          </Text>
          <Text>Bu bağlantıyı şimdi kaydedin. Kod tekrar görüntülenemez.</Text>
          {Platform.OS === "web" ? (
            <TextInput
              accessibilityLabel="Kampanya bağlantısı"
              value={issued.url}
              editable={false}
              selectTextOnFocus
              style={{ color: palette.text }}
            />
          ) : (
            action(
              "Kampanya bağlantısını paylaş",
              () =>
                void run(async () => {
                  if (Date.parse(issued.expiresAt) > Date.now())
                    await Share.share({ message: issued.url });
                }),
            )
          )}
          {confirmation === "REVOKE" ? (
            <>
              <Text>Bu bağlantı yeni ölçümlerde kullanılamayacak.</Text>
              {action(
                "İptali onayla",
                () =>
                  void run(async () => {
                    await campaign.revokeCampaignLink(
                      api,
                      businessId,
                      issued.token,
                    );
                    setIssued(undefined);
                    setConfirmation(undefined);
                  }),
              )}
              {action("Vazgeç", () => setConfirmation(undefined))}
            </>
          ) : (
            action("Bağlantıyı iptal et", () => setConfirmation("REVOKE"))
          )}
        </>
      )}
    </View>
  );
}
