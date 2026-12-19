"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeWindow,
  readVisualExperts,
  prepareVisualExpertBooking,
  sharedBookingEnabled,
  visualCosmeticServiceTerm,
  visualTargetCosmeticServiceTerm,
  type MvpApiClient,
  type MvpVisualSession,
  type DesiredLookExpertScope,
  type VisualExpertOptions as Options,
} from "@beauty-platform/types";
import type { CustomerBookingOffer } from "./CustomerBooking";

export function VisualExpertOptions({
  api,
  session,
  busy,
  run,
  bookingSetting,
  onOffer,
  target,
  expiresAt = session.expiresAt,
}: {
  api: MvpApiClient;
  session: MvpVisualSession;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  bookingSetting?: string;
  onOffer: (offer: CustomerBookingOffer) => void;
  target?: DesiredLookExpertScope;
  expiresAt?: string;
}) {
  const term = (
    target ? visualTargetCosmeticServiceTerm : visualCosmeticServiceTerm
  )(session.area, target?.serviceTerm ?? session.output?.searchQuery ?? "");
  const [options, setOptions] = useState<Options>();
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  function clear() {
    epoch.current++;
    setOptions(undefined);
    setMessage("");
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", clear);
    const timer = setTimeout(
      clear,
      Math.max(
        0,
        Math.min(
          2147483647,
          Date.parse(expiresAt) - Date.now(),
          Date.parse(session.expiresAt) - Date.now(),
        ),
      ),
    );
    return () => {
      epoch.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, [expiresAt, session.expiresAt]);
  if (!term || session.status !== "PLAN" || !activeWindow(expiresAt))
    return null;
  const current = (id: number) =>
    epoch.current === id &&
    !document.hidden &&
    activeWindow(expiresAt) &&
    activeWindow(session.expiresAt);
  async function load() {
    clear();
    const id = epoch.current;
    try {
      const next = await readVisualExperts(
        api,
        session,
        () => current(id),
        target,
      );
      if (current(id)) setOptions(next ?? undefined);
    } catch {
      if (current(id)) setMessage("Uzman seçenekleri veya izin doğrulanamadı.");
    }
  }
  async function choose(item: Options["items"][number]) {
    clear();
    const id = epoch.current;
    try {
      const offer = await prepareVisualExpertBooking(
        api,
        session,
        item,
        bookingSetting,
        () => current(id),
        target,
      );
      if (!current(id)) return;
      if (!offer) {
        setMessage(
          "Uzman, izin veya rezervasyon seçeneği artık geçerli değil. Listeyi yeniden kontrol et.",
        );
        return;
      }
      onOffer(offer);
    } catch {
      if (current(id))
        setMessage("Uzman ve güncel rezervasyon seçeneği doğrulanamadı.");
    }
  }
  return (
    <section aria-label="Uygun uzman seçenekleri">
      <h4>Uygun uzman seçenekleri</h4>
      <p>
        {term} ·{" "}
        {target
          ? "Senin seçtiğin hedef hizmet; AI uygunluk kararı değil."
          : "Doğrulanmış işletmelerde güncel hizmet ataması ve kayıtlı deneyim."}
      </p>
      <button type="button" disabled={busy} onClick={() => void run(load)}>
        {options ? "Uzmanları yenile" : "Uzmanları göster"}
      </button>
      {options && (
        <button type="button" onClick={clear}>
          Kapat
        </button>
      )}
      {message && <p role="status">{message}</p>}
      {options?.status === "NO_MATCH" && (
        <p>Bu hizmet için doğrulanmış, güncel uzman bulunamadı.</p>
      )}
      {options?.status === "CONSULTATION_UNCLEAR" && (
        <p>Hizmet hedefi henüz netleşmedi. Kataloğu inceleyebilirsin.</p>
      )}
      {options?.truncated && (
        <p>Sınırlı seçenek listesi; tüm uzmanların sıralaması değildir.</p>
      )}
      {options?.items.map((item) => (
        <article
          className="passport-visit-card"
          key={item.businessId + ":" + item.serviceId + ":" + item.staffId}
        >
          <strong>{item.staffName}</strong>
          <p>
            {item.businessName} · {item.serviceName}
          </p>
          {!!item.cities.length && <p>{item.cities.join(", ")}</p>}
          <p>
            Aktif hizmet ataması ·{" "}
            {item.completedAppointments > 0
              ? item.completedAppointments + " tamamlanmış hizmet randevusu"
              : "kayıtlı deneyim sayısı yok"}
          </p>
          {item.rating && (
            <p>
              ORZELL değerlendirmesi: {item.rating.average.toFixed(1)} / 5 (
              {item.rating.count})
            </p>
          )}
          {item.approvedPortfolioCount > 0 && (
            <p>{item.approvedPortfolioCount} onaylı portföy bağlantısı</p>
          )}
          {sharedBookingEnabled(bookingSetting, item) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => choose(item))}
            >
              Bu uzmanla randevu seç
            </button>
          ) : (
            <p>Web rezervasyonu henüz açık değil.</p>
          )}
        </article>
      ))}
      {options?.status === "OPTIONS" && (
        <p>
          Randevu ve işlem uygunluğu sonraki adımda kontrol edilir. Tıbbi yetki
          veya sonuç garantisi değildir.
        </p>
      )}
    </section>
  );
}
