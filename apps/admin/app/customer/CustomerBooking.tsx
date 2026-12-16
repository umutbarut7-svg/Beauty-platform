"use client";

import { useEffect, useRef, useState } from "react";
import {
  parsePublishedShareService,
  sharedBookingEnabled,
  serviceMatch,
  type MvpApiClient,
  type PassportEntry,
  type customerPanel,
  type OrzellShareTarget,
  type PublishedShareService,
} from "@beauty-platform/types";
import { Glyph } from "../DailyBoard";
import { SharedBooking } from "../discover/service/SharedBooking";
import {
  CustomerAssistant,
  type CustomerAssistantEntry,
} from "./CustomerAssistant";
import { CustomerBusinesses } from "./CustomerBusinesses";

const resourceId = /^[A-Za-z0-9_-]{1,64}$/;

export type CustomerBookingOffer = {
  target: OrzellShareTarget;
  service: PublishedShareService;
  city?: string;
};

export function CustomerBooking({
  api,
  busy,
  run,
  onBookingsChanged,
  onExpired,
  bookingSetting,
  discoveryEnabled,
  actorId,
  bookings,
  assistantEntry,
  passport,
  publication,
  onPublication,
  onSaveDemand,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onBookingsChanged: () => Promise<void>;
  onExpired: () => void;
  bookingSetting?: string;
  discoveryEnabled: boolean;
  actorId: string;
  bookings: readonly customerPanel.OwnBooking[];
  assistantEntry?: CustomerAssistantEntry;
  passport: readonly PassportEntry[];
  publication: (CustomerBookingOffer & { revision: number }) | null;
  onPublication: (offer: CustomerBookingOffer) => void;
  onSaveDemand: (selection: { service: string; city: string }) => void;
}) {
  const [linkTarget, setLinkTarget] = useState<OrzellShareTarget | null>(null);
  const target = publication?.target ?? linkTarget;
  const bookingHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (publication) bookingHeading.current?.focus();
  }, [publication]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const businessId = query.get("businessId") ?? "";
    const serviceId = query.get("serviceId") ?? "";
    const professionalId = query.get("professionalId");
    if (
      resourceId.test(businessId) &&
      resourceId.test(serviceId) &&
      (!professionalId || resourceId.test(professionalId))
    ) {
      setLinkTarget({
        businessId,
        serviceId,
        ...(professionalId ? { professionalId } : {}),
      });
    }
  }, []);

  async function load(
    choice: OrzellShareTarget,
    expiresAt?: string,
    city?: string,
  ) {
    const current = () =>
      expiresAt === undefined || Date.parse(expiresAt) > Date.now();
    if (!current()) throw new Error("Bu önerinin süresi doldu.");
    if (!sharedBookingEnabled(bookingSetting, choice)) return;
    if (
      expiresAt === undefined &&
      publication?.city === (city || undefined) &&
      publication?.target.businessId === choice.businessId &&
      publication.target.serviceId === choice.serviceId &&
      publication.target.professionalId === choice.professionalId
    ) {
      bookingHeading.current?.focus();
      return;
    }
    const query = new URLSearchParams({
      businessId: choice.businessId,
      serviceId: choice.serviceId,
      ...(choice.professionalId
        ? { professionalId: choice.professionalId }
        : {}),
    });
    if (city?.trim()) query.set("city", city.trim());
    const raw = await api.request<unknown>(
      "/discovery/shared-service?" + query,
    );
    if (!current()) throw new Error("Bu önerinin süresi doldu.");
    const parsed = parsePublishedShareService(raw, choice);
    const service =
      parsed && city
        ? serviceMatch.filterPublicationByCity(parsed, city)
        : parsed;

    if (!service || !service.locations.length || !service.professionals.length)
      throw new Error(
        city
          ? "Seçilen şehirde bu hizmet için açık şube bulunamadı."
          : "Bu hizmetin randevu seçenekleri şu anda açık değil.",
      );
    onPublication({ target: choice, service, ...(city ? { city } : {}) });
  }

  const enabled = target && sharedBookingEnabled(bookingSetting, target);

  return (
    <>
      <section
        aria-labelledby="yeni-randevu-baslik"
        id="yeni-randevu"
        tabIndex={-1}
      >
        <h2 id="yeni-randevu-baslik" ref={bookingHeading} tabIndex={-1}>
          Yeni randevu
        </h2>
        {!target && (
          <p className="customer-booking-options">
            {discoveryEnabled && (
              <a href="/discover" className="oz-explore">
                <span>
                  <Glyph name="spark" /> Hizmet ve uzman keşfet{" "}
                  <span aria-hidden="true">›</span>
                </span>
              </a>
            )}
            <a href="#bagli-isletmeler">
              <Glyph name="home" />
              Bağlı işletmelerden hizmet seç
            </a>
          </p>
        )}
        {target && !enabled && (
          <p>Bu hizmet için web randevusu şu anda kullanılamıyor.</p>
        )}
        {target && enabled && !publication && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => load(target))}
          >
            Seçilen hizmetin randevu saatlerini aç
          </button>
        )}
        {target && enabled && publication && (
          <>
            <p aria-live="polite">
              {publication.service.business.name} ·{" "}
              {publication.service.service.name}
            </p>
            <SharedBooking
              key={publication.revision}
              apiBase={api.baseUrl}
              existingSession={{
                api,
                onExpired,
                onBookingsChanged,
                onSaveDemand,
              }}
              target={target}
              published={publication.service}
            />
          </>
        )}
      </section>
      <CustomerBusinesses
        api={api}
        actorId={actorId}
        busy={busy}
        run={run}
        onBook={(choice) => void run(() => load(choice))}
        bookingSetting={bookingSetting}
      />
      <CustomerAssistant
        key={assistantEntry?.revision ?? 0}
        entry={assistantEntry}
        passport={passport}
        api={api}
        actorId={actorId}
        bookings={bookings}
        busy={busy}
        run={run}
        bookingSetting={bookingSetting}
        discoveryEnabled={discoveryEnabled}
        onBook={load}
      />
    </>
  );
}
