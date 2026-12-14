"use client";
import { useState } from "react";
import { launchGrowth as g, type MvpApiClient } from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  actorId: string;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  showReferrals?: boolean;
  referralOrigin?: string | null;
};
export function LaunchInterestPanel({
  api,
  actorId,
  busy,
  run,
  showReferrals = false,
  referralOrigin,
}: Props) {
  const [data, setData] = useState<Awaited<
      ReturnType<typeof g.readInterest>
    > | null>(null),
    [consent, setConsent] = useState(false);
  const [codes, setCodes] = useState<Awaited<
    ReturnType<typeof g.readOwnCodes>
  > | null>(null);
  const origin =
    referralOrigin === undefined
      ? process.env.NEXT_PUBLIC_ORZELL_SHARE_ORIGIN
      : referralOrigin;
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  return (
    <section
      id="yayin-ve-referanslar"
      tabIndex={-1}
      aria-label="Yayın bekleme listesi"
    >
      <h2>ORZELL yayın bekleme listesi</h2>
      <p>
        Hesabınızın yayın ilgisi kaydedilir. Bu kayıt randevu, reklam izni,
        öncelik veya bildirim garantisi değildir. SMS/e-posta gönderilmez.
        Kaydınızı istediğiniz zaman kaldırabilirsiniz.
      </p>
      {btn("Bekleme listesi durumumu kontrol et", async () => {
        setData(null);
        setConsent(false);
        setData(await g.readInterest(api, actorId));
      })}
      {data?.registered ? (
        <>
          <p>İlgi kaydınız mevcut.</p>
          {btn("Kaydımı kaldır", async () => {
            if (
              !window.confirm("Yayın ilgi kaydınızı kaldırmak istiyor musunuz?")
            )
              return;
            setData(null);
            setData(await g.setInterest(api, actorId, false));
          })}
        </>
      ) : data?.joiningEnabled ? (
        <>
          <label>
            <input
              type="checkbox"
              disabled={busy}
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            Yayın ilgimin hesabımla kaydedilmesini onaylıyorum.
          </label>
          <button
            type="button"
            disabled={busy || !consent}
            onClick={() =>
              void run(async () => {
                setData(null);
                setConsent(false);
                setData(await g.setInterest(api, actorId, true, consent));
              })
            }
          >
            Bekleme listesine katıl
          </button>
        </>
      ) : (
        data && <p>Yeni kayıt şu anda kapalı.</p>
      )}
      {showReferrals && origin && (
        <>
          <h2>Referans bağlantılarım</h2>
          <p>
            Yalnızca hesabınıza önceden atanmış geçerli kodlar. Paylaşım ödül
            veya dönüşüm kaydetmez.
          </p>
          {btn("Referans kodlarımı yükle", async () => {
            setCodes(null);
            setCodes(await g.readOwnCodes(api, actorId));
          })}
          {codes?.length === 0 && <p>Geçerli kod yok.</p>}
          {codes?.map((r) => (
            <article key={r.code}>
              <p>
                {r.businessName} ·{" "}
                {r.expiresAt
                  ? new Date(r.expiresAt).toLocaleString("tr-TR")
                  : "Süre tanımlı değil"}
              </p>
              <label>
                Bağlantı
                <input readOnly value={g.referralShareUrl(origin, r.code)} />
              </label>
            </article>
          ))}
        </>
      )}
    </section>
  );
}
