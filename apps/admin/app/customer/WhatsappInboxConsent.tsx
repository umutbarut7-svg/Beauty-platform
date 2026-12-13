"use client";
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
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {title}
    </button>
  );
  return (
    <section>
      <h3>WhatsApp gelen mesaj izni</h3>
      {action("WhatsApp iznini kontrol et", () => load())}
      {consent === null && (
        <p>Bu işletmede WhatsApp gelen kutusu pilotu şu anda kullanılamıyor.</p>
      )}
      {consent && <p>{whatsapp.consentLabels[consent.status]}</p>}
      {consent && consent.status !== "ENABLED" && !consent.verificationText && (
        <>
          <p>
            Onaydan sonra bu işletmeye WhatsApp üzerinden gönderdiğin yeni
            mesajların metni ORZELL'deki işletme paneline aktarılabilir.
          </p>
          {!expanded && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setExpanded(true)}
            >
              İzin seçeneklerini göster
            </button>
          )}
          {expanded &&
            action("Kabul et ve doğrulama metnini oluştur", () => load(true))}
        </>
      )}
      {consent?.verificationText && (
        <>
          <p>
            Bu metni değiştirmeden, işletmenin pilot için bildirdiği resmi
            WhatsApp numarasına kendi WhatsApp hesabından gönder. Sonra iznini
            yeniden kontrol et.
          </p>
          <p>{consent.verificationText}</p>
        </>
      )}
      {(consent?.status === "PENDING" || consent?.status === "ENABLED") &&
        action("WhatsApp iznini kaldır", () => load(false))}
    </section>
  );
}
