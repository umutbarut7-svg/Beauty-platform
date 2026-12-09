"use client";
import { useRef, useState } from "react";
import {
  MvpApiClient,
  serviceMatch as m,
  type PublishedShareService,
} from "@beauty-platform/types";
export function ServiceMatchPanel({ apiBase }: { apiBase: string }) {
  const [api] = useState(() => new MvpApiClient(apiBase)),
    [service, setService] = useState(""),
    [city, setCity] = useState(""),
    [verifiedOnly, setVerifiedOnly] = useState(false);
  const [results, setResults] = useState<Awaited<
      ReturnType<typeof m.readServiceMatches>
    > | null>(null),
    [selected, setSelected] = useState<PublishedShareService | null>(null),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const lock = useRef(false);
  function clear() {
    setResults(null);
    setSelected(null);
    setNotice("");
  }
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch {
      setNotice(
        "Sonuç doğrulanamadı. Hizmet veya bağlantı bilgilerini kontrol edin.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function search(more = false) {
    const prior = more ? results : null;
    if (more && !prior?.nextCursor) return;
    setSelected(null);
    setResults(null);
    const next = await m.readServiceMatches(
      api,
      { service, city, verifiedOnly },
      prior?.nextCursor ?? undefined,
    );
    const seen = new Set(prior?.items.map((x) => x.businessId) ?? []);
    if (
      prior &&
      (next.nextCursor === prior.nextCursor ||
        next.items.some((x) => seen.has(x.businessId)))
    )
      throw new Error("Discovery page changed");
    setResults({
      ...next,
      items: [...(prior?.items ?? []), ...next.items],
      noMatch: !prior?.items.length && next.noMatch,
    });
  }
  return (
    <section aria-label="Hizmet eşleştirme">
      <p>
        Hizmet adıyla mevcut kayıtlar aranır. Üretken AI, tıbbi değerlendirme
        veya sonuç garantisi değildir. Kişisel bilgi yazmayın.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => search());
        }}
      >
        <label>
          Aradığınız hizmet
          <input
            required
            minLength={2}
            maxLength={120}
            disabled={busy}
            value={service}
            onChange={(e) => {
              clear();
              setService(e.target.value);
            }}
            placeholder="Örn. saç bakımı"
          />
        </label>
        <label>
          Şehir (isteğe bağlı)
          <input
            maxLength={100}
            disabled={busy}
            value={city}
            onChange={(e) => {
              clear();
              setCity(e.target.value);
            }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={verifiedOnly}
            disabled={busy}
            onChange={(e) => {
              clear();
              setVerifiedOnly(e.target.checked);
            }}
          />
          Yalnızca doğrulanmış işletmeler
        </label>
        <button disabled={busy || service.trim().length < 2}>
          Hizmetleri bul
        </button>
      </form>
      {notice && <p role="alert">{notice}</p>}
      {busy && <p role="status">Kontrol ediliyor…</p>}
      {results?.noMatch && (
        <p>
          Bu aramada uygun kayıt bulunamadı. Aradığınız hizmet adını veya şehri
          değiştirebilirsiniz.{" "}
          <a href="/customer">
            Hesabınızdan talep oluşturabilir ve uygun seçenekleri kontrol
            edebilirsiniz.
          </a>
        </p>
      )}
      {results?.items.map((b) => (
        <article key={b.businessId}>
          <h2>{b.name}</h2>
          <p>
            {b.city ?? "Şehir bilgisi yok"} ·{" "}
            {b.verified ? "İşletme doğrulanmış" : "İşletme doğrulaması yok"}
          </p>
          {b.services.map((s) => (
            <p key={s.id}>
              {s.name} · Katalog fiyatı {s.price} {s.currency} ·{" "}
              {s.durationMinutes} dakika{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setSelected(null);
                    setSelected(await m.readMatchPublication(api, b, s.id));
                  })
                }
              >
                Güncel uzmanları incele
              </button>
            </p>
          ))}
        </article>
      ))}
      {results?.nextCursor && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => search(true))}
        >
          Diğer sonuçlar
        </button>
      )}
      {results && (
        <p>
          Sonuçlar mevcut katalog ve sınırlı aday kümesine dayanır; tüm
          işletmeleri kapsamayabilir. Müsaitlik henüz kontrol edilmedi.
        </p>
      )}
      {selected && (
        <article aria-label="Güncel hizmet">
          <h2>
            {selected.business.name} · {selected.service.name}
          </h2>
          {!selected.professionals.length && (
            <p>Bu hizmet için güncel uzman kaydı bulunamadı.</p>
          )}
          {!selected.locations.length && <p>Aktif konum bulunamadı.</p>}
          {selected.professionals.map((p) => (
            <p key={p.id}>
              {p.displayName} · {p.price} {selected.service.currency} ·{" "}
              {p.durationMinutes} dakika{" "}
              {selected.locations.length > 0 && (
                <a href={m.matchBookingPath(selected, p.id)}>
                  Hizmet ve randevu seçenekleri
                </a>
              )}
            </p>
          ))}
          <p>
            Uzman ataması doğrulandı; saat ve konum uygunluğu rezervasyon
            ekranında yeniden kontrol edilir.
          </p>
        </article>
      )}
    </section>
  );
}
