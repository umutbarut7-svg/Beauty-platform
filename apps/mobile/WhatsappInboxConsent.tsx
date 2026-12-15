import { ActionButton } from "./ActionButton";
import { View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import {
  whatsappInbox as whatsapp,
  type MvpApiClient,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (task: () => Promise<void>) => Promise<void>;
};
export function WhatsappInboxConsent({ api, businessId, busy, run }: Props) {
  const [consent, setConsent] = useState<whatsapp.Consent | null>();
  const [expanded, setExpanded] = useState(false);
  async function load(enabled?: boolean) {
    if (enabled !== undefined) setConsent(undefined);
    const next = await whatsapp.inboxConsent(api, businessId, enabled);
    setConsent(next);
    setExpanded(false);
  }
  const action = (title: string, fn: () => Promise<void>) => (
    <ActionButton title={title} disabled={busy} onPress={() => void run(fn)} />
  );
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">WhatsApp gelen mesaj izni</Text>
      {action("WhatsApp iznini kontrol et", () => load())}
      {consent === null && (
        <Text>
          Bu işletmede WhatsApp gelen kutusu pilotu şu anda kullanılamıyor.
        </Text>
      )}
      {consent && <Text>{whatsapp.consentLabels[consent.status]}</Text>}
      {consent && consent.status !== "ENABLED" && !consent.verificationText && (
        <>
          <Text>
            Onaydan sonra bu işletmeye WhatsApp üzerinden gönderdiğin yeni
            mesajların metni ORZELL'deki işletme paneline aktarılabilir.
          </Text>
          {!expanded && (
            <ActionButton
              title="İzin seçeneklerini göster"
              disabled={busy}
              onPress={() => setExpanded(true)}
            />
          )}
          {expanded &&
            action("Kabul et ve doğrulama metnini oluştur", () => load(true))}
        </>
      )}
      {consent?.verificationText && (
        <>
          <Text>
            Bu metni değiştirmeden, işletmenin pilot için bildirdiği resmi
            WhatsApp numarasına kendi WhatsApp hesabından gönder. Sonra iznini
            yeniden kontrol et.
          </Text>
          <Text selectable>{consent.verificationText}</Text>
        </>
      )}
      {(consent?.status === "PENDING" || consent?.status === "ENABLED") &&
        action("WhatsApp iznini kaldır", () => load(false))}
    </View>
  );
}
