"use client";
import { useRef, useState } from "react";
import {
  MvpApiClient,
  serviceMatch as m,
  type PublishedShareService,
} from "@beauty-platform/types";
import {
  readCatalogMatches,
  type CatalogSearchMode,
} from "./discovery-catalog";

type SearchMode = "service" | CatalogSearchMode;
type DiscoveryMatch = m.ServiceMatch & {
  professionals?: { id: string; displayName: string }[];
};

const labels: Record<SearchMode, string> = {
  service: "Hizmet adı",
  business: "İşletme adı",
  professional: "Uzman adı",
};

export function ServiceMatchPanel({
  apiBase,
  customerEnabled,
}: {
  apiBase: string;
  customerEnabled: boolean;
}) {
  const [api] = useState(() => new MvpApiClient(apiBase)),
    [name, setName] = useState(""),
    [mode, setMode] = useState<SearchMode>("service"),
    [city, setCity] = useState(""),
    [verifiedOnly, setVerifiedOnly] = useState(false);
  const [results, setResults] = useState<{
      items: DiscoveryMatch[];
      nextCursor: string | null;
      noMatch: boolean;
    } | null>(null),
    [selected, setSelected] = useState<{
      publication: PublishedShareService;
      specialistIds?: string[];
    } | null>(null),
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
      setNotice("İşlem tamamlanamadı. Lütfen tekrar deneyin.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function search(more = false) {
    const prior = more ? results : null;
    if (more && !prior?.nextCursor) return;
    if (!more) {
      setSelected(null);
      setResults(null);
    }
    const cursor = prior?.nextCursor ?? undefined;
    const next =
      mode === "service"
        ? await m.readServiceMatches(
            api,
            { service: name, city, verifiedOnly },
            cursor,
          )
        : await readCatalogMatches(api, mode, name, city, verifiedOnly, cursor);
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
  const publication = selected?.publication;
  const specialists = publication?.professionals.filter(
    (professional) =>
      !selected?.specialistIds ||
      selected.specialistIds.includes(professional.id),
  );

  return (
    <section aria-label="Keşif araması">
      <p>Arama alanına iletişim veya sağlık bilgilerinizi yazmayın.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => search());
        }}
      >
        <label>
          Arama türü
          <select
            value={mode}
            disabled={busy}
            onChange={(event) => {
              const nextMode = event.target.value;
              if (
                nextMode === "service" ||
                nextMode === "business" ||
                nextMode === "professional"
              ) {
                clear();
                setMode(nextMode);
                setName("");
              }
            }}
          >
            <option value="service">Hizmet</option>
            <option value="business">İşletme</option>
            <option value="professional">Uzman</option>
          </select>
        </label>
        <label>
          {labels[mode]}
          <input
            required
            minLength={2}
            maxLength={120}
            disabled={busy}
            value={name}
            onChange={(e) => {
              clear();
              setName(e.target.value);
            }}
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
        <button disabled={busy || name.trim().length < 2}>Ara</button>
      </form>
      {notice && <p role="alert">{notice}</p>}
      {busy && <p role="status">Kontrol ediliyor…</p>}
      {results?.noMatch && (
        <p>
          Bu aramada uygun kayıt bulunamadı. Arama terimini veya şehri
          değiştirebilirsiniz.{" "}
          {customerEnabled && (
            <a href="/customer">Hesabınızdan hizmet talebi oluşturun</a>
          )}
        </p>
      )}
      {results?.items.map((b) => (
        <article key={b.businessId}>
          <h2>{b.name}</h2>
          <p>
            {b.city ?? "Şehir bilgisi yok"} ·{" "}
            {b.verified ? "İşletme doğrulanmış" : "İşletme doğrulaması yok"}
          </p>
          {mode === "professional" &&
            b.professionals?.map((professional) => (
              <p key={professional.id}>{professional.displayName}</p>
            ))}
          {b.services.length === 0 && (
            <p>Rezervasyona açık hizmet bulunamadı.</p>
          )}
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
                    setSelected({
                      publication: await m.readMatchPublication(api, b, s.id),
                      specialistIds:
                        mode === "professional"
                          ? (b.professionals?.map(
                              (professional) => professional.id,
                            ) ?? [])
                          : undefined,
                    });
                  })
                }
              >
                Güncel uzmanları incele
              </button>
            </p>
          ))}
          {publication?.business.id === b.businessId && specialists && (
            <section aria-label="Güncel hizmet" aria-live="polite">
              <h2>
                {publication.business.name} · {publication.service.name}
              </h2>
              {!specialists.length && (
                <p>
                  Bu hizmet için aramaya uyan güncel uzman ataması bulunamadı.
                </p>
              )}
              {!publication.locations.length && <p>Aktif konum bulunamadı.</p>}
              {specialists.map((p) => (
                <p key={p.id}>
                  {p.displayName} · {p.price} {publication.service.currency} ·{" "}
                  {p.durationMinutes} dakika{" "}
                  {publication.locations.length > 0 && (
                    <a href={m.matchBookingPath(publication, p.id)}>
                      Hizmet ve randevu seçenekleri
                    </a>
                  )}
                </p>
              ))}
              {specialists.length > 0 && publication.locations.length > 0 && (
                <p>
                  Saat ve konum uygunluğu rezervasyon ekranında kontrol edilir.
                </p>
              )}
            </section>
          )}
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
    </section>
  );
}
