"use client";

import { useState } from "react";
import {
  businessGrowth,
  providerConnections,
  type MvpApiClient,
} from "@beauty-platform/types";

export function GooglePublish({
  api,
  businessId,
  accountId,
  locations,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  accountId: string;
  locations: { id: string; name: string }[];
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof businessGrowth.readShareCandidates>>>();
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [summary, setSummary] = useState("");
  const [campaignUrl, setCampaignUrl] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] =
    useState<
      Awaited<ReturnType<typeof providerConnections.publishApprovedGooglePost>>
    >();
  const location = locations.find(({ id }) => id === locationId);
  const service = services?.find(({ id }) => id === serviceId);
  const editable = !busy && !submitting && !status;
  return (
    <section aria-label="Google yayın pilotu">
      <h5>Google yayın pilotu</h5>
      {!services && (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setServices(
                await businessGrowth.readShareCandidates(api, businessId),
              );
            })
          }
        >
          Yayın taslağı hazırla
        </button>
      )}
      {services && (
        <>
          <label>
            Google konumu{" "}
            <select
              disabled={!editable}
              value={locationId}
              onChange={(e) => {
                setLocationId(e.target.value);
                setConfirm(false);
              }}
            >
              <option value="">Konum seç</option>
              {locations.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Yayındaki ORZELL hizmeti{" "}
            <select
              disabled={!editable}
              value={serviceId}
              onChange={(e) => {
                setServiceId(e.target.value);
                setConfirm(false);
              }}
            >
              <option value="">Hizmet seç</option>
              {services.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Yayın metni{" "}
            <textarea
              disabled={!editable}
              value={summary}
              maxLength={1500}
              onChange={(e) => {
                setSummary(e.target.value);
                setConfirm(false);
              }}
            />
          </label>
          <label>
            Kampanya bağlantısı (isteğe bağlı)
            <input
              type="url"
              disabled={!editable}
              value={campaignUrl}
              maxLength={2048}
              onChange={(e) => {
                setCampaignUrl(e.target.value);
                setConfirm(false);
              }}
            />
          </label>
          {editable &&
            location &&
            service &&
            summary.trim() &&
            (!confirm ? (
              <button type="button" onClick={() => setConfirm(true)}>
                Yayını gözden geçir
              </button>
            ) : (
              <>
                <p>
                  {location.name} · {service.name}. Onayladığınızda metin
                  Google’a gönderilir.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void run(async () => {
                      const key = globalThis.crypto.randomUUID();
                      const campaign = providerConnections.googleCampaignFields(
                        campaignUrl,
                        process.env.NEXT_PUBLIC_ORZELL_SHARE_ORIGIN,
                        businessId,
                        serviceId,
                      );
                      setSubmitting(true);
                      setConfirm(false);
                      const result =
                        await providerConnections.publishApprovedGooglePost(
                          api,
                          businessId,
                          {
                            accountId,
                            locationId,
                            serviceId,
                            summary,
                            ...campaign,
                          },
                          key,
                        );
                      setStatus(result);
                      setSubmitting(false);
                    })
                  }
                >
                  Google’a göndermeyi onayla
                </button>
                <button type="button" onClick={() => setConfirm(false)}>
                  Vazgeç
                </button>
              </>
            ))}
        </>
      )}
      {submitting && !busy && (
        <p role="alert">
          Yayın sonucu doğrulanamadı. Yeni bir gönderim yapmadan önce Google
          İşletme Profilini kontrol edin.
        </p>
      )}
      {status && (
        <p role="status">
          Google durumu ·{" "}
          {status === "LIVE"
            ? "Yayında"
            : status === "PROCESSING"
              ? "İşleniyor"
              : "Reddedildi"}
        </p>
      )}
    </section>
  );
}
