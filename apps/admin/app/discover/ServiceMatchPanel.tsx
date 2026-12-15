"use client";
import { useEffect, useRef, useState } from "react";
import {
  portfolio,
  storefront,
  customerPanel,
  googlePlaces,
  MvpApiClient,
  type discoveryCategories,
  serviceMatch as m,
  type PublishedShareService,
} from "@beauty-platform/types";
import {
  readCatalogMatches,
  type CatalogSearchMode,
} from "./discovery-catalog";

import { StreetDetail } from "./StreetDetail";
import { DiscoverySectorPicker } from "./DiscoverySectorPicker";

type SearchMode = "service" | CatalogSearchMode;
type DiscoveryMatch = m.ServiceMatch & {
  district?: string | null;
  description?: string | null;
  professionals?: {
    id: string;
    displayName: string;
    title?: string | null;
    portfolioLinks?: string[];
    staffRating?: { average: number; count: number };
  }[];
};

const searchModes = [
  ["service", "Hizmet"],
  ["business", "İşletme"],
  ["professional", "Uzman"],
] as const;
const labels: Record<SearchMode, string> = {
  service: "Hizmet adı",
  business: "İşletme adı",
  professional: "Uzman adı",
};

function GoogleScore({ value }: { value: unknown }) {
  const score = googlePlaces.parseGoogleRating(value);
  if (!score) return null;
  return (
    <div className="discovery-google-score">
      <span>{googlePlaces.googleRatingLabel(score)}</span>
      {score.writeUrl && (
        <a href={score.writeUrl} target="_blank" rel="noopener noreferrer">
          Google’da değerlendir ↗
        </a>
      )}
    </div>
  );
}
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
  const [order, setOrder] = useState<m.ExpertOrder>("default");
  const [category, setCategory] =
    useState<discoveryCategories.DiscoveryCategoryFilter | null>(null);
  const lock = useRef(false);
  const [retry, setRetry] = useState<null | (() => Promise<void>)>(null);
  const [facet, filter] = useState<storefront.Facet>("all");
  function clear() {
    filter("all");
    setRetry(null);
    setResults(null);
    setSelected(null);
    setNotice("");
  }
  async function run(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setRetry(null);
    setBusy(true);
    setNotice("");
    try {
      await fn();
    } catch {
      setRetry(() => fn);
      setNotice("Sonuçlar alınamadı. Bağlantınızı kontrol edin.");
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
      mode === "service" && !category
        ? await m.readServiceMatches(
            api,
            { service: name, city, verifiedOnly },
            cursor,
          )
        : await readCatalogMatches(
            api,
            mode,
            name,
            city,
            verifiedOnly,
            cursor,
            category,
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
  const rows = storefront.visible(results?.items ?? [], facet);
  const pins = storefront.places(rows);
  const publication = selected?.publication;
  const offerHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (publication) offerHeading.current?.focus();
  }, [publication]);
  const specialists = publication?.professionals.filter(
    (professional) =>
      !selected?.specialistIds ||
      selected.specialistIds.includes(professional.id),
  );

  return (
    <section className="public-discovery-search" aria-label="Keşif araması">
      <form
        aria-describedby="discovery-search-guidance"
        onSubmit={(e) => {
          e.preventDefault();
          void run(() => search());
        }}
      >
        <fieldset className="discovery-mode">
          <legend>Arama türü</legend>
          {searchModes.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="discovery-mode"
                value={value}
                checked={mode === value}
                disabled={busy}
                onChange={() => {
                  clear();
                  setMode(value);
                  setCategory(null);
                  setName("");
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        {mode === "service" && (
          <DiscoverySectorPicker
            api={api}
            busy={busy}
            selected={category}
            onChange={(value) => {
              clear();
              setCategory(value);
            }}
          />
        )}
        <div className="discovery-criteria">
          <label>
            {labels[mode]}
            <input
              required={!category}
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
        </div>
        <p id="discovery-search-guidance">
          Arama alanına iletişim veya sağlık bilgilerinizi yazmayın.
        </p>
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
        <button
          disabled={
            busy ||
            ((!category || name.trim().length > 0) && name.trim().length < 2)
          }
        >
          Ara
        </button>
      </form>
      {notice && (
        <div role="alert">
          {notice}{" "}
          {retry && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(retry)}
            >
              Yeniden dene
            </button>
          )}
        </div>
      )}
      {results && !results.noMatch && (
        <>
          <div
            className="oz-facets"
            role="group"
            aria-label="Yüklenen işletmeleri filtrele"
          >
            {storefront.facets.map(([key, label]) => (
              <button
                type="button"
                key={key}
                disabled={busy}
                aria-pressed={key === facet}
                onClick={() => {
                  filter(key);
                  setSelected(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <p role="status">
            {rows.length} / {results.items.length} işletme gösteriliyor
            {results.nextCursor ? " · Daha fazla sonuç var" : ""}
          </p>
        </>
      )}
      {busy && <p role="status">Kontrol ediliyor…</p>}
      {results?.noMatch && (
        <p>
          {(verifiedOnly || city.trim()) && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                clear();
                setCity("");
                setVerifiedOnly(false);
              }}
            >
              Şehir ve doğrulama filtrelerini temizle
            </button>
          )}{" "}
          Bu aramada uygun kayıt bulunamadı. Arama terimini veya şehri
          değiştirebilirsiniz.{" "}
          {customerEnabled && (
            <a href="/customer#hizmet-taleplerim">
              Hesabınızdan hizmet talebi oluşturun
            </a>
          )}
        </p>
      )}
      {pins.length > 0 && (
        <details className="oz-places">
          <summary>Konum özeti · {pins.length} işletme</summary>
          <div className="oz-map">
            <span>Kuzey ↑</span>
            {pins.map(({ row, left, top }, i) => (
              <a
                key={row.businessId}
                aria-label={row.name}
                href={"#salon-" + row.businessId}
                style={{ left: left + "%", top: top + "%" }}
              >
                {i + 1}
              </a>
            ))}
          </div>
          {pins.map(({ row }, i) => (
            <a key={row.businessId} href={"#salon-" + row.businessId}>
              {i + 1} · {row.name}
            </a>
          ))}
        </details>
      )}
      <div className="discovery-results">
        {rows.map((b) => (
          <article
            className="discovery-result"
            id={"salon-" + b.businessId}
            key={b.businessId}
          >
            {b.cover && (
              <img
                src={b.cover}
                alt={b.name}
                loading="lazy"
                referrerPolicy="no-referrer"
                style={{
                  width: "100%",
                  aspectRatio: "2.5",
                  objectFit: "cover",
                  borderRadius: 16,
                }}
              />
            )}
            <h2>{b.name}</h2>
            <GoogleScore value={b.googleRating} />
            <p>
              {[b.district, b.city].filter(Boolean).join(" · ") ||
                "Şehir bilgisi yok"}{" "}
              · {b.verified ? "İşletme doğrulanmış" : "İşletme doğrulaması yok"}
            </p>
            {b.description && <p>{b.description}</p>}
            {b.point && <StreetDetail point={b.point} name={b.name} />}
            {customerEnabled && /^[A-Za-z0-9_-]{1,64}$/.test(b.businessId) && (
              <a
                className="oz-shop"
                href={`/customer?shop=${encodeURIComponent(b.businessId)}#randevularim`}
              >
                Randevusuz ürün siparişi · {b.name} ›
              </a>
            )}
            {b.professionals?.map((professional) => (
              <div className="oz-expert" key={professional.id}>
                <span className="oz-monogram" aria-hidden="true">
                  {professional.displayName
                    .trim()
                    .slice(0, 1)
                    .toLocaleUpperCase("tr")}
                </span>
                <div>
                  <strong>{professional.displayName}</strong>{" "}
                  {professional.title}{" "}
                  {customerPanel.staffRatingLabel(professional.staffRating)}
                  {!!professional.portfolioLinks?.length && (
                    <details>
                      <summary style={{ paddingBlock: 12, cursor: "pointer" }}>
                        {professional.displayName} · Portföy
                      </summary>
                      <div
                        style={{
                          display: "flex",
                          gap: 12,
                          overflowX: "auto",
                          alignItems: "center",
                        }}
                      >
                        {portfolio
                          .samples(professional.portfolioLinks)
                          .map(({ url, kind }, i) => (
                            <a
                              key={url}
                              href={url}
                              rel="noopener noreferrer"
                              target="_blank"
                              style={{ minWidth: 120 }}
                            >
                              {kind === "Fotoğraf" && (
                                <img
                                  alt={
                                    professional.displayName +
                                    " çalışma " +
                                    (i + 1)
                                  }
                                  loading="lazy"
                                  referrerPolicy="no-referrer"
                                  src={url}
                                  style={{
                                    width: 120,
                                    height: 145,
                                    objectFit: "cover",
                                    borderRadius: 16,
                                    display: "block",
                                  }}
                                />
                              )}
                              {kind} · {i + 1} ↗
                            </a>
                          ))}
                      </div>
                    </details>
                  )}
                </div>
              </div>
            ))}
            {b.services.length === 0 && (
              <p>Rezervasyona açık hizmet bulunamadı.</p>
            )}
            {b.services.map((s) => (
              <div className="discovery-service" key={s.id}>
                <div>
                  <h3>{s.name}</h3>
                  <p>
                    Katalog fiyatı {s.price} {s.currency} · {s.durationMinutes}{" "}
                    dakika
                  </p>
                </div>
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
                  Uzmanları ve randevuyu incele
                </button>
              </div>
            ))}
            {publication?.business.id === b.businessId && specialists && (
              <section aria-label="Güncel hizmet" aria-live="polite">
                <h3 ref={offerHeading} tabIndex={-1}>
                  {publication.business.name} · {publication.service.name}
                </h3>
                {!specialists.length && (
                  <p>
                    Bu hizmet için aramaya uyan güncel uzman ataması bulunamadı.
                  </p>
                )}
                {!publication.locations.length && (
                  <p>Aktif konum bulunamadı.</p>
                )}
                {specialists.length > 1 && (
                  <label>
                    Uzman sıralaması
                    <select
                      value={order}
                      onChange={(e) =>
                        setOrder(
                          e.target.value === "price"
                            ? "price"
                            : e.target.value === "duration"
                              ? "duration"
                              : "default",
                        )
                      }
                    >
                      <option value="default">Katalog sırası</option>
                      <option value="price">En düşük fiyat</option>
                      <option value="duration">En kısa işlem süresi</option>
                    </select>
                  </label>
                )}
                {m.orderExperts(specialists, order).map((p) => (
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
                    Saat ve konum uygunluğu rezervasyon ekranında kontrol
                    edilir.
                  </p>
                )}
              </section>
            )}
          </article>
        ))}
      </div>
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
