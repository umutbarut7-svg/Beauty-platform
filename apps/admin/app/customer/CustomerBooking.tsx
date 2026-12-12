"use client";

import { useEffect, useState } from "react";
import {
  parsePublishedShareService,
  sharedBookingEnabled,
  type MvpApiClient,
  type OrzellShareTarget,
  type PublishedShareService,
} from "@beauty-platform/types";
import { SharedBooking } from "../discover/service/SharedBooking";

const resourceId = /^[A-Za-z0-9_-]{1,64}$/;

export function CustomerBooking({
  api,
  busy,
  run,
  onBookingsChanged,
  onExpired,
  bookingSetting,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onBookingsChanged: () => Promise<void>;
  onExpired: () => void;
  bookingSetting?: string;
}) {
  const [target, setTarget] = useState<OrzellShareTarget | null>(null);
  const [published, setPublished] = useState<PublishedShareService | null>(
    null,
  );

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
      setTarget({
        businessId,
        serviceId,
        ...(professionalId ? { professionalId } : {}),
      });
    }
  }, []);

  async function load(choice: OrzellShareTarget) {
    const query = new URLSearchParams({
      businessId: choice.businessId,
      serviceId: choice.serviceId,
      ...(choice.professionalId
        ? { professionalId: choice.professionalId }
        : {}),
    });
    const raw = await api.request<unknown>(
      "/discovery/shared-service?" + query,
    );
    const service = parsePublishedShareService(raw, choice);
    if (!service) throw new Error("Hizmet bilgisi doğrulanamadı.");
    setPublished(service);
  }

  const enabled = target && sharedBookingEnabled(bookingSetting, target);

  return (
    <section aria-label="Yeni randevu">
      <h2>Yeni randevu</h2>
      <p>
        <a href="/discover">Hizmet keşfet</a>
      </p>
      {target && !enabled && (
        <p>Bu hizmet için web randevusu şu anda kullanılamıyor.</p>
      )}
      {target && enabled && !published && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => load(target))}
        >
          Seçilen hizmetin randevu saatlerini aç
        </button>
      )}
      {target && enabled && published && (
        <SharedBooking
          apiBase={api.baseUrl}
          existingSession={{ api, onExpired, onBookingsChanged }}
          target={target}
          published={published}
        />
      )}
    </section>
  );
}
