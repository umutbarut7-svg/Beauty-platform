"use client";
import { useEffect, useRef, useState } from "react";
import {
  portfolio,
  storefront,
  customerPanel,
  googlePlaces,
  MvpApiClient,
  ApiError,
  bookingBasket,
  sharedBookingEnabled,
  type OrzellShareTarget,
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
import { SharedBooking } from "./service/SharedBooking";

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
  bookingSetting,
}: {
  apiBase: string;
  customerEnabled: boolean;
  bookingSetting?: string;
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
  const [booking, setBooking] = useState<{
    target: OrzellShareTarget;
    published: PublishedShareService;
  } | null>(null);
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
    setBooking(null);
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
      setBooking(null);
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
  const bookingHeading = useRef<HTMLHeadingElement>(null);
  const selectedCity = city.trim();
  useEffect(() => {
    if (booking) bookingHeading.current?.focus();
  }, [booking]);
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
          {busy ? "Aranıyor…" : category ? "Seçime göre ara" : "Ara"}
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
      {pins.length > 0 && <LocationOverview pins={pins} />}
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
                      setBooking(null);
                      setSelected(null);
                      setSelected({
                        publication: await m.readMatchPublication(
                          api,
                          b,
                          s.id,
                          {
                            city: selectedCity,
                          },
                        ),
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
              <section aria-label="Güncel hizmet">
                <h3 ref={offerHeading} tabIndex={-1}>
                  {publication.business.name} · {publication.service.name}
                </h3>
                {!specialists.length && (
                  <p>
                    {selectedCity
                      ? "Bu şehirde hizmete uygun güncel uzman bulunamadı."
                      : "Bu hizmet için aramaya uyan güncel uzman ataması bulunamadı."}
                  </p>
                )}
                {!publication.locations.length && (
                  <p>
                    {selectedCity
                      ? "Bu şehirde rezervasyona açık şube bulunamadı."
                      : "Aktif şube bulunamadı."}
                  </p>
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
                {publication.locations.length > 0 && selectedCity && (
                  <ul
                    className="discovery-branches"
                    aria-label="Rezervasyona açık şubeler"
                  >
                    {publication.locations.map((branch) => (
                      <li key={branch.id}>{branch.name}</li>
                    ))}
                  </ul>
                )}
                <div className="discovery-experts">
                  {m.orderExperts(specialists, order).map((p) => {
                    const target = {
                      businessId: publication.business.id,
                      serviceId: publication.service.id,
                      professionalId: p.id,
                    };
                    const active = booking?.target.professionalId === p.id;
                    const canBook =
                      publication.locations.length > 0 &&
                      sharedBookingEnabled(bookingSetting, target);
                    return (
                      <div className="discovery-expert" key={p.id}>
                        <span className="oz-monogram" aria-hidden="true">
                          {p.displayName
                            .trim()
                            .slice(0, 1)
                            .toLocaleUpperCase("tr")}
                        </span>
                        <div className="discovery-expert-details">
                          <strong>{p.displayName}</strong>
                          <span>
                            {new Intl.NumberFormat("tr-TR", {
                              style: "currency",
                              currency: publication.service.currency,
                            }).format(Number(p.price))}
                            {bookingBasket.perUnit(publication.service.measure)
                              ? " / adet"
                              : ""}
                            {" · "}
                            {p.durationMinutes} dk
                          </span>
                        </div>
                        {selectedCity && canBook && (
                          <button
                            type="button"
                            disabled={busy}
                            aria-label={
                              p.displayName + " ile randevu seçeneklerini aç"
                            }
                            aria-expanded={active}
                            onClick={() => {
                              if (active) {
                                bookingHeading.current?.focus();
                                return;
                              }
                              void run(async () => {
                                setBooking(null);
                                try {
                                  const published =
                                    await m.readMatchPublication(
                                      api,
                                      b,
                                      target.serviceId,
                                      {
                                        city: selectedCity,
                                        professionalId: p.id,
                                      },
                                    );
                                  if (published.locations.length) {
                                    setBooking({ target, published });
                                    return;
                                  }
                                } catch (error) {
                                  if (
                                    !(error instanceof ApiError) ||
                                    error.status !== 404
                                  )
                                    throw error;
                                }
                                setNotice(
                                  "Bu uzmanın seçilen şehirde rezervasyona açık şubesi kalmadı.",
                                );
                              });
                            }}
                          >
                            Randevu
                          </button>
                        )}
                        {!selectedCity && publication.locations.length > 0 && (
                          <a href={m.matchBookingPath(publication, p.id)}>
                            Hizmet ve randevu seçenekleri
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
                {booking && (
                  <section
                    className="discovery-booking"
                    aria-labelledby="kesif-randevu"
                  >
                    <h3 id="kesif-randevu" ref={bookingHeading} tabIndex={-1}>
                      {booking.published.professionals[0]?.displayName} ile
                      randevu
                    </h3>
                    <SharedBooking
                      key={booking.target.professionalId}
                      apiBase={apiBase}
                      target={booking.target}
                      published={booking.published}
                    />
                  </section>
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

function LocationOverview({
  pins,
}: {
  pins: ReturnType<typeof storefront.places<DiscoveryMatch>>;
}) {
  const [open, setOpen] = useState(false);
  const [chosen, choose] = useState<string>();
  const index = Math.max(
    0,
    pins.findIndex(({ row }) => row.businessId === chosen),
  );
  const active = pins[index]?.row;
  if (!active) return null;
  function step(by: number) {
    const target = pins[(index + by + pins.length) % pins.length];
    if (target) choose(target.row.businessId);
  }
  return (
    <details
      className="oz-places"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>Konum özeti · {pins.length} işletme</summary>
      <div className="oz-map">
        <span>Kuzey ↑</span>
        {pins.map(({ row, left, top }, i) => (
          <button
            type="button"
            key={row.businessId}
            aria-pressed={index === i}
            aria-label={row.name + " · " + (i + 1)}
            onClick={() => choose(row.businessId)}
            style={{ left: left + "%", top: top + "%" }}
          >
            {i + 1}
          </button>
        ))}
      </div>
      <div className="oz-map-controls">
        {pins.length > 1 && (
          <button
            type="button"
            onClick={() => step(-1)}
            aria-label="Önceki işletme"
          >
            ‹
          </button>
        )}
        {active.cover && (
          <img
            className="oz-pin-cover"
            loading="lazy"
            src={active.cover}
            alt=""
            referrerPolicy="no-referrer"
          />
        )}
        <div aria-live="polite" aria-atomic="true">
          <small>
            {index + 1} / {pins.length} ·{" "}
            {[active.district, active.city].filter(Boolean).join(" · ") ||
              "Konum"}
          </small>
          <a href={"#salon-" + active.businessId}>{active.name} ›</a>
        </div>
        {pins.length > 1 && (
          <button
            type="button"
            onClick={() => step(1)}
            aria-label="Sonraki işletme"
          >
            ›
          </button>
        )}
      </div>
      {open && active.point && (
        <StreetDetail
          key={active.businessId}
          point={active.point}
          name={active.name}
        />
      )}
      {pins.length > 1 && (
        <details>
          <summary>Konum listesini aç</summary>
          {pins.map(({ row }, i) => (
            <a
              className="oz-place-link"
              key={row.businessId}
              href={"#salon-" + row.businessId}
            >
              {i + 1} · {row.name}
            </a>
          ))}
        </details>
      )}
    </details>
  );
}
