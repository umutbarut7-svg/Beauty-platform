import { useState } from "react";
import { Button, TextInput, View } from "react-native";
import {
  googleAdsValidation as controls,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, palette } from "./ui";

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
  const [enabled, setEnabled] = useState<boolean>();
  const [form, setForm] = useState(controls.emptyForm);
  const [confirmed, setConfirmed] = useState(false);
  const [done, setDone] = useState(false);
  function update(next: controls.Form) {
    setForm(next);
    setConfirmed(false);
    setDone(false);
  }
  return (
    <View style={{ gap: 8 }}>
      {enabled === undefined && (
        <Button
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
          <Button
            title={
              "AB siyasi reklamı içerir" +
              (form.declaration === "YES" ? " ✓" : "")
            }
            disabled={busy}
            onPress={() => update({ ...form, declaration: "YES" })}
          />
          <Button
            title={
              "AB siyasi reklamı içermez" +
              (form.declaration === "NO" ? " ✓" : "")
            }
            disabled={busy}
            onPress={() => update({ ...form, declaration: "NO" })}
          />
          {!confirmed ? (
            <Button
              title="Yalnızca doğrulama için onayla"
              disabled={busy || !controls.complete(form)}
              onPress={() => setConfirmed(true)}
            />
          ) : (
            <>
              <Text>
                Girdiğiniz alanlar doğrulama için Google Ads’e gönderilecek.
              </Text>
              <Button
                title="Google Ads’te doğrula"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    setConfirmed(false);
                    setDone(false);
                    await controls.validateDraft(
                      api,
                      businessId,
                      draftId,
                      form,
                    );
                    setDone(true);
                  })
                }
              />
              <Button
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
        </>
      )}
    </View>
  );
}
