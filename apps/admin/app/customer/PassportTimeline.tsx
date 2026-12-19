"use client";
import { useCallback, useState, type ReactNode } from "react";
import {
  historicalBookingTarget,
  passportVisitDate,
  passportUsedProducts,
  type MvpApiClient,
  type OrzellShareTarget,
  type PassportEntry,
} from "@beauty-platform/types";
import { PassportPhotos } from "./PassportPhotos";

export function PassportTimeline({
  api,
  items,
  rebook,
  assistant,
  outcomes,
  more,
}: {
  api: MvpApiClient;
  items: readonly PassportEntry[];
  rebook: (target: OrzellShareTarget | null) => ReactNode;
  assistant: (businessId: string) => ReactNode;
  outcomes: Record<string, string>;
  more?: boolean;
}) {
  const [photoId, setPhotoId] = useState<string>();
  const closePhotos = useCallback(() => setPhotoId(undefined), []);
  if (!items.length) return null;
  const products = passportUsedProducts(items);
  return (
    <>
      {products.length > 0 && (
        <details className="passport-product-overview">
          <summary>
            <span>
              <strong>Kullanılan ürünler</strong>
              <small>
                {products.length} farklı ürün adı
                {more ? " · yüklenen kayıtlar" : ""}
              </small>
            </span>
          </summary>
          <ul>
            {products.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </details>
      )}
      <h3>Bakım geçmişim</h3>
      <ol className="passport-timeline">
        {items.map((item) => {
          const visit = passportVisitDate(item);
          const label = item.appointment?.service.name ?? "Bakım sonucu";
          return (
            <li key={item.id}>
              <time className="passport-visit-date" dateTime={visit.instant}>
                <strong>{visit.day}</strong>
                <span>{visit.month}</span>
                <small>{visit.year}</small>
              </time>
              <article className="passport-visit-card">
                <header>
                  <h4>{label}</h4>
                  {item.appointment && <p>{item.appointment.business.name}</p>}
                </header>
                <p className="passport-visit-summary">{item.summary}</p>
                {item.appointment?.products?.length ? (
                  <div className="passport-visit-products">
                    <span>Kullanılan ürünler</span>
                    <ul>
                      {item.appointment.products.map((name, i) => (
                        <li key={i}>{name}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {item.satisfaction && (
                  <p className="passport-visit-feedback">
                    Memnuniyet ·{" "}
                    {outcomes[item.satisfaction.outcome] ?? "Bildirildi"}
                  </p>
                )}
                {photoId === item.id ? (
                  <PassportPhotos
                    key={item.id}
                    api={api}
                    resultId={item.id}
                    onClose={closePhotos}
                  />
                ) : (
                  <button
                    type="button"
                    className="customer-secondary"
                    aria-expanded={false}
                    aria-label={label + " önce / sonra fotoğrafları"}
                    onClick={() => setPhotoId(item.id)}
                  >
                    Önce / sonra fotoğrafları
                  </button>
                )}
                <div className="passport-visit-actions">
                  {rebook(
                    historicalBookingTarget(item.businessId, item.appointment),
                  )}
                  {assistant(item.businessId)}
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </>
  );
}
