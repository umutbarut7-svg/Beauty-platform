"use client";
import { useState } from "react";
import {
  campaignLinks as g,
  businessGrowth as growth,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { ServiceQr } from "./discover/service/ServiceQr";
type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
};
export function CampaignLinksPanel({ api, businessId, busy, run }: Props) {
  const [options, setOptions] = useState<Awaited<
      ReturnType<typeof g.readCampaignOptions>
    > | null>(null),
    [services, setServices] = useState<Awaited<
      ReturnType<typeof growth.readShareCandidates>
    > | null>(null),
    [campaign, setCampaign] = useState(""),
    [service, setService] = useState(""),
    [issued, setIssued] = useState<Awaited<
      ReturnType<typeof g.issueCampaignLink>
    > | null>(null),
    [summary, setSummary] = useState<Awaited<
      ReturnType<typeof g.readCampaignSummary>
    > | null>(null),
    [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const origin = process.env.NEXT_PUBLIC_ORZELL_SHARE_ORIGIN;
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  return (
    <section aria-label="Kampanya bağlantıları">
      <h4>Kampanya bağlantıları ve QR</h4>
      <p>
        Yalnızca mevcut aktif kampanyalar. Ödül, reklam veya ödeme oluşturulmaz.
      </p>
      {btn("İzinli randevu ölçümünü yükle", async () => {
        setSummary(null);
        setSummary(await g.readCampaignSummary(api, businessId));
      })}
      {summary && (
        <p>
          Son 30 gün: {summary.linked} izinli bağlantı kaydı ·{" "}
          {summary.completed} tamamlanmış randevu
          {summary.returning !== null &&
            ` · ${summary.returning} geri dönen müşteri randevusu`}
          .
        </p>
      )}
      {summary?.revenue && (
        <div>
          <h5>İzinli tamamlanan randevuların tahsilatı</h5>
          {!summary.revenue.items.length && <p>Kayıtlı tahsilat yok.</p>}
          {summary.revenue.items.map((row) => (
            <p key={`${row.campaignId}:${row.currency}`}>
              {row.campaignName} · {row.currency} · Tahsilat{" "}
              {formatMinorUnits(row.collectedMinor, row.currency)} · İade{" "}
              {formatMinorUnits(row.refundedMinor, row.currency)} · İade sonrası{" "}
              {formatMinorUnits(row.netMinor, row.currency)}
            </p>
          ))}
          {summary.revenue.truncated && (
            <p>İlk 100 kampanya ve para birimi satırı gösteriliyor.</p>
          )}
        </div>
      )}
      {origin && (
        <>
          {!issued &&
            !uncertain &&
            btn("Aktif kampanya ve hizmetleri yükle", async () => {
              setOptions(null);
              setServices(null);
              setCampaign("");
              setService("");
              const [a, b] = await Promise.all([
                g.readCampaignOptions(api, businessId),
                growth.readShareCandidates(api, businessId),
              ]);
              setOptions(a);
              setServices(b);
            })}
          {options && services && !issued && !uncertain && (
            <>
              <label>
                Kampanya
                <select
                  value={campaign}
                  disabled={busy}
                  onChange={(e) => setCampaign(e.target.value)}
                >
                  <option value="">Seçin</option>
                  {options.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Hizmet
                <select
                  value={service}
                  disabled={busy}
                  onChange={(e) => setService(e.target.value)}
                >
                  <option value="">Seçin</option>
                  {services.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              {campaign &&
                service &&
                btn("Kampanya bağlantısı oluştur", async () => {
                  const option = options.find((x) => x.id === campaign);
                  if (!option || !services.some((x) => x.id === service))
                    throw new Error("Invalid selection");
                  const expiry = g.campaignLinkExpiry(option.endsAt);
                  if (
                    !window.confirm(
                      "En fazla 7 gün geçerli herkese açık kampanya bağlantısı oluşturulsun mu?",
                    )
                  )
                    return;
                  setNotice(
                    "Sonuç belirsizse yeni bağlantı oluşturmadan işletme yöneticisiyle kontrol edin.",
                  );
                  setUncertain(true);
                  setIssued(
                    await g.issueCampaignLink(
                      api,
                      businessId,
                      campaign,
                      service,
                      expiry,
                      origin,
                    ),
                  );
                  setUncertain(false);
                  setNotice(
                    "Bağlantıyı kopyalayın; kod tekrar görüntülenemez.",
                  );
                })}
            </>
          )}
          {issued && (
            <>
              <label>
                Kampanya bağlantısı
                <input readOnly value={issued.url} />
              </label>
              <p>
                Geçerlilik: {new Date(issued.expiresAt).toLocaleString("tr-TR")}
              </p>
              <ServiceQr url={issued.url} />
              {btn("Bağlantıyı iptal et", async () => {
                if (
                  !window.confirm(
                    "Bu bağlantı yeni ölçüm için kullanılamaz. İptal edilsin mi?",
                  )
                )
                  return;
                await g.revokeCampaignLink(api, businessId, issued.token);
                setIssued(null);
                setNotice("Bağlantı iptal edildi.");
              })}
            </>
          )}
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
