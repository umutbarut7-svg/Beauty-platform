"use client";
import { useState } from "react";
import {
  customerDemand as d,
  demandNoticeClient,
  sharedBookingEnabled,
  type MvpApiClient,
  type DemandInbox,
  type PublishedShareService,
} from "@beauty-platform/types";
import type { CustomerBookingOffer } from "./CustomerBooking";
type Props = {
  api: MvpApiClient;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  bookingSetting?: string;
  onBook: (offer: CustomerBookingOffer) => void;
  initialService?: string;
  initialCity?: string;
};
export function CustomerDemands({
  api,
  busy,
  run,
  bookingSetting,
  onBook,
  initialService = "",
  initialCity = "",
}: Props) {
  const [service, setService] = useState(initialService),
    [city, setCity] = useState(initialCity),
    [consent, setConsent] = useState(false),
    [notify, setNotify] = useState(false);
  const [requests, setRequests] = useState<Awaited<
      ReturnType<typeof d.readDemands>
    > | null>(null),
    [inbox, setInbox] = useState<DemandInbox | null>(null),
    [matches, setMatches] = useState<Awaited<
      ReturnType<typeof d.checkDemandSelection>
    > | null>(null),
    [published, setPublished] = useState<PublishedShareService | null>(null),
    [notice, setNotice] = useState("");
  const btn = (text: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {text}
    </button>
  );
  function clearResults() {
    setMatches(null);
    setPublished(null);
  }
  async function refresh() {
    setRequests(null);
    setInbox(null);
    clearResults();
    const [a, b] = await Promise.all([
      d.readDemands(api),
      demandNoticeClient(api).list(),
    ]);
    setRequests(a);
    setInbox(b);
  }
  async function check(id: string) {
    clearResults();
    setNotice("");
    const next = await d.checkDemandSelection(api, id);
    setMatches(next);
  }
  return (
    <section
      id="hizmet-taleplerim"
      tabIndex={-1}
      aria-label="Hizmet taleplerim"
    >
      <h2>Hizmet taleplerim</h2>
      <p>
        Aradığınız hizmeti bulamadıysanız talep bırakabilirsiniz. Yalnızca
        hizmet ve şehir yazın; sağlık veya iletişim bilgisi paylaşmayın.
      </p>
      <label>
        Hizmet
        <input
          maxLength={120}
          disabled={busy}
          value={service}
          onChange={(e) => {
            setService(e.target.value);
            setConsent(false);
            setNotify(false);
          }}
        />
      </label>
      <label>
        Şehir
        <input
          maxLength={100}
          disabled={busy}
          value={city}
          onChange={(e) => {
            setCity(e.target.value);
            setConsent(false);
            setNotify(false);
          }}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={consent}
          disabled={busy}
          onChange={(e) => {
            setConsent(e.target.checked);
            if (!e.target.checked) setNotify(false);
          }}
        />
        Talebimin kaydedilmesini ve uygun işletmeler için kimlik bilgisi
        içermeyen talep sinyali oluşturulmasını onaylıyorum.
      </label>
      <label>
        <input
          type="checkbox"
          checked={notify}
          disabled={busy || !consent}
          onChange={(e) => setNotify(e.target.checked)}
        />
        En fazla 7 otomatik kontrol ve uygun seçenek bulunursa uygulama içi
        bildirim istiyorum (isteğe bağlı).
      </label>
      <button
        type="button"
        disabled={
          busy ||
          !consent ||
          service.trim().length < 2 ||
          city.trim().length < 2
        }
        onClick={() =>
          void run(async () => {
            setNotice("");
            clearResults();
            await d.createDemand(api, service, city, consent, notify);
            setService("");
            setCity("");
            setConsent(false);
            setNotify(false);
            await refresh();
            setNotice(
              "Talep kaydı doğrulandı. Aynı talep varsa yeniden etkinleştirilmez.",
            );
          })
        }
      >
        Talebi kaydet
      </button>
      {btn("Taleplerimi ve bildirimlerimi yenile", refresh)}
      {notice && <p role="status">{notice}</p>}
      {requests && (
        <>
          <h3>Son 20 talep</h3>
          {!requests.length && <p>Kayıtlı talep yok.</p>}
          {requests.map((r) => (
            <article key={r.id}>
              <p>
                {r.service} · {r.city} ·{" "}
                {r.status === "REVIEWED"
                  ? "İşletme tarafından incelendi"
                  : r.status === "PENDING"
                    ? "Bekliyor"
                    : "Daha önce seçenek bulundu"}
              </p>
              {r.resultSkill !== "SERVICE_ONLY" && (
                <p>Doğrulanmış beceri kriteri mevcut.</p>
              )}
              {btn("Güncel seçenekleri kontrol et", () => check(r.id))}
              {btn("Otomatik kontrolü durdur", async () => {
                if (
                  !window.confirm(
                    "Otomatik kontrol ve mevcut bildirimi durdurulsun mu?",
                  )
                )
                  return;
                await d.stopDemand(api, r.id);
                await refresh();
                setNotice("Otomatik kontrol durduruldu.");
              })}
              {btn("Talebi kaldır", async () => {
                if (
                  !window.confirm(
                    "Talep, uygulama içi bildirimi ve doğrudan talep sinyalleri kaldırılacak. Randevularınız değişmez. Onaylıyor musunuz?",
                  )
                )
                  return;
                await d.stopDemand(api, r.id, true);
                await refresh();
                setNotice("Talep kaldırıldı.");
              })}
            </article>
          ))}
        </>
      )}
      {inbox && (
        <>
          <h3>Talep bildirimleri · Okunmamış: {inbox.unreadCount}</h3>
          {!inbox.items.length && <p>Bildirim yok.</p>}
          {inbox.items.map((n) => (
            <article key={n.id}>
              <p>
                {n.readAt === null ? "Yeni · " : ""}Talebinize uygun seçenek
                bulundu · {new Date(n.createdAt).toLocaleString("tr-TR")}
              </p>
              {n.readAt === null &&
                btn("Okundu işaretle", async () => {
                  setInbox(null);
                  const client = demandNoticeClient(api);
                  await client.read(n.id);
                  setInbox(await client.list());
                })}
              {btn("Seçenekleri tekrar kontrol et", () => check(n.id))}
            </article>
          ))}
        </>
      )}
      {matches && (
        <>
          <h3>Güncel seçenekler</h3>
          {!matches.items.length && <p>Uygun seçenek bulunamadı.</p>}
          {matches.items.map((b) => (
            <article key={b.businessId}>
              <p>
                {b.name} · {b.city ?? "Şehir bilgisi yok"}
              </p>
              {b.services.map((s) => {
                const target = { businessId: b.businessId, serviceId: s.id };
                const canBook = sharedBookingEnabled(bookingSetting, target);
                return (
                  <p key={s.id}>
                    {s.name} · {s.price} {s.currency}{" "}
                    {btn(
                      canBook ? "Randevu seçeneklerini aç" : "Hizmeti incele",
                      async () => {
                        setNotice("");
                        setPublished(null);
                        const service = await d.readMatchPublication(
                          api,
                          b,
                          s.id,
                          { city: matches.city },
                        );
                        if (
                          canBook &&
                          service.locations.length &&
                          service.professionals.length
                        ) {
                          onBook({ target, service, city: matches.city });
                          return;
                        }
                        setPublished(service);
                        if (canBook)
                          setNotice(
                            "Bu hizmet için güncel randevu seçeneği bulunamadı.",
                          );
                      },
                    )}
                  </p>
                );
              })}
            </article>
          ))}
          <p>
            Müsaitlik veya sonuç garantisi değildir. Doğrulanmış beceri
            talebinde tüm hizmet uzmanlarının aynı beceriye sahip olduğu
            varsayılmaz.
          </p>
        </>
      )}
      {published && (
        <article>
          <h3>
            {published.business.name} · {published.service.name}
          </h3>
          {published.professionals.map((p) => (
            <p key={p.id}>
              {p.displayName} · {p.price} {published.service.currency}
            </p>
          ))}
          <p>
            Güncel hizmet atamaları; beceri kanıtı veya boş saat garantisi
            değildir.
          </p>
        </article>
      )}
    </section>
  );
}
