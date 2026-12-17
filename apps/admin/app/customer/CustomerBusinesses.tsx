"use client";

import { WhatsappInboxConsent } from "./WhatsappInboxConsent";
import { useState } from "react";
import {
  customerAssistant,
  portfolio,
  sharedBookingEnabled,
  type MvpApiClient,
  type MvpCatalog,
  type OrzellShareTarget,
} from "@beauty-platform/types";

export function CustomerBusinesses({
  api,
  actorId,
  busy,
  run,
  onBook,
  bookingSetting,
}: {
  api: MvpApiClient;
  actorId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onBook: (target: OrzellShareTarget) => void;
  bookingSetting?: string;
}) {
  const [businesses, setBusinesses] = useState<
    customerAssistant.BusinessChoice[] | null
  >(null);
  const [catalog, setCatalog] = useState<MvpCatalog | null>(null);

  async function refresh() {
    setBusinesses(null);
    setCatalog(null);
    setBusinesses(await customerAssistant.readChoices(api, actorId));
  }

  async function loadCatalog(businessId: string) {
    setCatalog(null);
    const next = await api.request<MvpCatalog>(
      "/mvp/v1/catalog/" + encodeURIComponent(businessId),
    );
    if (
      next.id !== businessId ||
      !Array.isArray(next.services) ||
      !Array.isArray(next.staff)
    )
      throw new Error("İşletme kataloğu doğrulanamadı.");
    setCatalog(next);
  }

  return (
    <section
      id="bagli-isletmeler"
      tabIndex={-1}
      aria-label="Bağlı işletmelerim"
    >
      <h2>Bağlı işletmelerim</h2>
      <button type="button" disabled={busy} onClick={() => void run(refresh)}>
        İşletmelerimi {businesses ? "yenile" : "göster"}
      </button>
      {businesses?.length === 0 && <p>Bağlı işletme bulunamadı.</p>}
      {businesses && businesses.length > 0 && (
        <ul>
          {businesses.map((business) => (
            <li key={business.businessId}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => loadCatalog(business.businessId))}
              >
                {business.name} hizmetlerini göster
              </button>
            </li>
          ))}
        </ul>
      )}
      {catalog && (
        <>
          <h3>{catalog.name}</h3>
          {!!catalog.staff.length && (
            <section aria-label="Uzmanlar">
              <h4>Uzmanlar</h4>
              <ul>
                {catalog.staff.map((person) => {
                  const photo =
                    catalog.isVerified === true
                      ? portfolio.sample(person.publicAvatarUrl)
                      : null;
                  return (
                    <li
                      key={person.id}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      {photo?.kind === "Fotoğraf" ? (
                        <img
                          src={photo.url}
                          alt={
                            person.displayName + " · yayınlı profil fotoğrafı"
                          }
                          width={48}
                          height={48}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          style={{ borderRadius: "50%", objectFit: "cover" }}
                          onError={(event) => {
                            event.currentTarget.hidden = true;
                          }}
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          style={{
                            display: "inline-grid",
                            placeItems: "center",
                            width: 48,
                            height: 48,
                            borderRadius: "50%",
                            border: "1px solid currentColor",
                          }}
                        >
                          {person.displayName
                            .trim()
                            .slice(0, 1)
                            .toLocaleUpperCase("tr-TR")}
                        </span>
                      )}
                      <span>
                        {person.displayName}
                        {person.title ? " · " + person.title : ""}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
          <WhatsappInboxConsent
            key={JSON.stringify([actorId, catalog.id])}
            api={api}
            businessId={catalog.id}
            busy={busy}
            run={run}
          />
          {catalog.services.length === 0 && (
            <p>Rezervasyona açık hizmet yok.</p>
          )}
          <ul>
            {catalog.services.map((service) => {
              const target = { businessId: catalog.id, serviceId: service.id };
              return (
                <li key={service.id}>
                  {service.name} · {service.durationMinutes} dk
                  {sharedBookingEnabled(bookingSetting, target) && (
                    <>
                      {" "}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onBook(target)}
                      >
                        {service.name} için randevu seç
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
