"use client";
import { useRef, useState } from "react";
import {
  businessGrowth,
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

export function GoogleBookingEligibility({
  api,
  businessId,
  accountId,
  locationId,
  locationName,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  accountId: string;
  locationId: string;
  locationName: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [eligibility, setEligibility] =
    useState<
      Awaited<ReturnType<typeof provider.readGoogleBookingEligibility>>
    >();
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof businessGrowth.readShareCandidates>>>();
  const [selected, setSelected] = useState<{ id: string; name: string }>();
  const [receipt, setReceipt] = useState<string>();
  const attempt = useRef<string | undefined>(undefined);
  const [submitted, setSubmitted] = useState(false);
  const load = () =>
    run(async () => {
      setServices(await businessGrowth.readShareCandidates(api, businessId));
    });
  const approve = () =>
    run(async () => {
      if (!selected || attempt.current) return;
      attempt.current = globalThis.crypto.randomUUID();
      setSubmitted(true);
      setReceipt(
        (
          await provider.createGoogleAppointmentLink(
            api,
            businessId,
            accountId,
            locationId,
            selected.id,
            attempt.current,
          )
        ).linkId,
      );
    });
  const check = () =>
    run(async () => {
      setEligibility(undefined);
      setEligibility(
        await provider.readGoogleBookingEligibility(
          api,
          businessId,
          accountId,
          locationId,
        ),
      );
    });
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void check()}>
        {locationName} · Google rezervasyon bağlantısı uygunluğu
      </button>
      {eligibility && (
        <p role="status">
          {eligibility.appointment || eligibility.onlineAppointment
            ? [
                "Bu konum için desteklenen bağlantılar",
                ...(eligibility.appointment ? ["Randevu"] : []),
                ...(eligibility.onlineAppointment ? ["Çevrimiçi randevu"] : []),
              ].join(" · ")
            : "Google bu konum için randevu bağlantısı türü döndürmedi."}
        </p>
      )}
      {eligibility?.appointment && eligibility.appointmentLinkPilotEnabled && (
        <section
          aria-label={locationName + " Google randevu bağlantısı pilotu"}
        >
          {!services && (
            <button type="button" disabled={busy} onClick={() => void load()}>
              Randevu bağlantısı için hizmet seç
            </button>
          )}
          {services?.length === 0 && (
            <p>Yayınlanmış rezervasyon hizmeti bulunamadı.</p>
          )}
          {!submitted &&
            services?.map((item) => (
              <button
                type="button"
                key={item.id}
                disabled={busy}
                onClick={() => setSelected(item)}
              >
                {item.name}
              </button>
            ))}
          {selected && !submitted && (
            <div>
              <p>
                {selected.name} hizmetinin ORZELL rezervasyon bağlantısı{" "}
                {locationName} için Google’a gönderilecek.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void approve()}
              >
                Pilot randevu bağlantısını onayla
              </button>
            </div>
          )}
          {receipt && (
            <p role="status">
              Google randevu bağlantısını oluşturdu. Kayıt {receipt}
            </p>
          )}
          {submitted && !receipt && !busy && (
            <p role="status">
              Google sonucu doğrulanamadı. Yeniden göndermeden önce pilot
              kaydını kontrol edin.
            </p>
          )}
        </section>
      )}
    </>
  );
}
