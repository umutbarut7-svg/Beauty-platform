import { ActionButton } from "./ActionButton";
import { useState } from "react";
import { TextInput, View } from "react-native";
import {
  googleAdsValidation as controls,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function GoogleAdsValidation({
  api,
  businessId,
  draftId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  draftId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const palette = useOrzellPalette();
  const [enabled, setEnabled] = useState<boolean>();
  const [form, setForm] = useState(controls.emptyForm);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);
  const [fingerprint, setFingerprint] = useState<string>();
  const [createConfirmed, setCreateConfirmed] = useState(false);
  const [campaignStatus, setCampaignStatus] = useState<string>();

  function createPaused() {
    if (!createConfirmed || !fingerprint) return;
    void run(async () => {
      setCreateConfirmed(false);
      setFingerprint(undefined);
      setDone(false);
      setCampaignStatus(undefined);
      setCampaignStatus(
        await controls.createPaused(
          api,
          businessId,
          draftId,
          form,
          fingerprint,
        ),
      );
    });
  }

  function checkCampaign() {
    void run(async () => {
      setCampaignStatus(await controls.pausedStatus(api, businessId, draftId));
    });
  }

  function update(next: controls.Form) {
    setForm(next);
    setFingerprint(undefined);
    setCreateConfirmed(false);
    setConfirmed(false);
    setDone(false);
  }
  return (
    <View style={{ gap: 8 }}>
      {enabled === undefined && (
        <ActionButton
          title="Google Ads pilot doğrulama durumunu kontrol et"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              setEnabled(await controls.isEnabled(api, businessId));
            })
          }
        />
      )}
      {enabled === false && (
        <Text>Bu işletmede Google Ads doğrulaması etkin değil.</Text>
      )}
      {enabled && (
        <>
          <Text>
            Arama kampanyası · Duraklatılmış · Manuel tıklama başı teklif
          </Text>
          <Text>
            Hedef, taslaktaki hizmetin ORZELL rezervasyon bağlantısıdır.
          </Text>
          {controls.fields.map(([key, label, maxLength]) => (
            <TextInput
              key={key}
              accessibilityLabel={label}
              placeholder={label}
              placeholderTextColor={palette.muted}
              style={{ color: palette.text, backgroundColor: palette.field }}
              value={form[key]}
              maxLength={maxLength}
              editable={!busy}
              onChangeText={(value) => update({ ...form, [key]: value })}
            />
          ))}
          <Text>AB siyasi reklam beyanı</Text>
          <ActionButton
            title={
              "AB siyasi reklamı içerir" +
              (form.declaration === "YES" ? " ✓" : "")
            }
            disabled={busy}
            onPress={() => update({ ...form, declaration: "YES" })}
          />
          <ActionButton
            title={
              "AB siyasi reklamı içermez" +
              (form.declaration === "NO" ? " ✓" : "")
            }
            disabled={busy}
            onPress={() => update({ ...form, declaration: "NO" })}
          />
          {!confirmed ? (
            <ActionButton
              title="Yalnızca doğrulama için onayla"
              disabled={busy || !controls.complete(form)}
              onPress={() => setConfirmed(true)}
            />
          ) : (
            <>
              <Text>
                Girdiğiniz alanlar doğrulama için Google Ads’e gönderilecek.
              </Text>
              <ActionButton
                title="Google Ads’te doğrula"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    setConfirmed(false);
                    setDone(false);
                    setFingerprint(undefined);
                    setCreateConfirmed(false);
                    setFingerprint(
                      await controls.validateDraft(
                        api,
                        businessId,
                        draftId,
                        form,
                      ),
                    );
                    setDone(true);
                  })
                }
              />
              <ActionButton
                title="Vazgeç"
                disabled={busy}
                onPress={() => setConfirmed(false)}
              />
            </>
          )}
          {done && (
            <Text accessibilityRole="alert">
              Google Ads doğrulaması geçti. Kampanya oluşturma, yayın veya
              harcama işlemi yapılmadı.
            </Text>
          )}
          {fingerprint && (
            <>
              <ActionButton
                title={
                  createConfirmed
                    ? "Oluşturma onayını kaldır"
                    : "Duraklatılmış kampanya oluşturmayı onayla"
                }
                disabled={busy}
                onPress={() => setCreateConfirmed(!createConfirmed)}
              />
              <ActionButton
                title="Google Ads’te duraklatılmış kampanya oluştur"
                disabled={busy || !createConfirmed}
                onPress={createPaused}
              />
            </>
          )}
          <ActionButton
            title="Google Ads kampanya durumunu kontrol et"
            disabled={busy}
            onPress={checkCampaign}
          />
          {campaignStatus && (
            <Text accessibilityRole="alert">{campaignStatus}</Text>
          )}
        </>
      )}
    </View>
  );
}
