"use client";
import { useState } from "react";
import { ServiceQr } from "./discover/service/ServiceQr";
import { AdDrafts } from "./AdDrafts";
import { CampaignLinksPanel } from "./CampaignLinksPanel";
import { businessGrowth as g, type MvpApiClient } from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
export function BusinessGrowth({
  api,
  businessId,
  timezone,
  busy,
  run,
}: Props) {
  const [data, setData] = useState<g.Dashboard | null>(null),
    [services, setServices] = useState<Awaited<
      ReturnType<typeof g.readShareCandidates>
    > | null>(null);
  const [serviceId, setServiceId] = useState(""),
    [draft, setDraft] = useState<Awaited<
      ReturnType<typeof g.prepareServiceShare>
    > | null>(null),
    [approved, setApproved] = useState(false),
    [verified, setVerified] = useState(false),
    [notice, setNotice] = useState("");
  const [professionalId, setProfessionalId] = useState("");
  const [professionals, setProfessionals] = useState<
    NonNullable<typeof draft>["published"]["professionals"]
  >([]);
  const [channelId, setChannelId] = useState("");
  const channel = g.connectChannel(channelId);
  const [window, setWindow] = useState<g.DemandWindow>("ROLLING_30_DAYS"),
    [demand, setDemand] = useState<g.DemandDashboard | null>(null);
  const date = (v: string) =>
    new Date(v).toLocaleString("tr-TR", { timeZone: timezone });
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  const origin = process.env.NEXT_PUBLIC_ORZELL_SHARE_ORIGIN;
  function clearShare() {
    setDraft(null);
    setApproved(false);
    setVerified(false);
    setNotice("");
  }
  async function prepare(nextProfessionalId = professionalId) {
    clearShare();
    if (!origin || !services?.some((s) => s.id === serviceId))
      throw new Error("Share origin or service unavailable");
    const next = await g.prepareServiceShare(api, origin, {
      businessId,
      serviceId,
      ...(nextProfessionalId ? { professionalId: nextProfessionalId } : {}),
    });
    if (!nextProfessionalId) setProfessionals(next.published.professionals);
    setDraft(next);
  }
  return (
    <section aria-label="Müşteri edinimi ve büyüme">
      <h3 id="business-acquisition-heading" tabIndex={-1}>
        Müşteri edinimi ve büyüme
      </h3>
      <p>Kayda dayalı ölçümler; reklam, mesaj veya ödül işlemi başlatılmaz.</p>
      {btn("Büyüme ölçümlerini yükle", async () => {
        setData(null);
        setData(await g.readGrowthDashboard(api, businessId));
      })}
      {data && (
        <>
          <h4>Pazarlama etkileşimleri</h4>
          <p>
            {date(data.attribution.since)} – {date(data.attribution.until)}
          </p>
          {!data.attribution.sources.length && <p>Kayıtlı etkileşim yok.</p>}
          {g.socialTouchSummary(data.attribution.sources)?.map((x) => (
            <p key={x.channel}>
              {x.channel}: {x.touches} etkileşim
            </p>
          ))}
          {data.attribution.truncated && <p>İlk 50 kaynak gösteriliyor.</p>}
          <h5>Kaynak bazında farklı kayıt kimlikleri</h5>
          {data.attribution.identifiedSubjectsBySource.map((x) => (
            <p key={x.source}>
              {x.source}: {x.subjects}
            </p>
          ))}
          {data.attribution.identifiedSubjectsTruncated && (
            <p>İlk 50 kaynak gösteriliyor.</p>
          )}
          <p>
            Kimlikler doğrulanmış kullanıcı değildir; kaynaklar arasında tekrar
            edebilir. Kanal dönüşümü, müşteri edinme maliyeti ve gelir
            doğrulanmadı.
          </p>
          <h4>Tamamlanan hizmetler</h4>
          <p>
            {date(data.bookings.since)} – {date(data.bookings.until)}
          </p>
          <dl>
            <dt>Tamamlanan randevu</dt>
            <dd>{data.bookings.bookings}</dd>
            <dt>Farklı müşteri kayıtları</dt>
            <dd>{data.bookings.customers}</dd>
            <dt>İlk tamamlanan hizmeti bu dönemde gözlenen müşteri</dt>
            <dd>{data.bookings.firstObservedCustomers}</dd>
          </dl>
          <h4>Son 30 günde oluşturulan randevuların mevcut durumu</h4>
          <p>
            {date(data.cohort.since)} – {date(data.cohort.until)}
          </p>
          <dl>
            <dt>Toplam</dt>
            <dd>{data.cohort.total}</dd>
            <dt>Tamamlanan</dt>
            <dd>{data.cohort.completed}</dd>
            <dt>İptal</dt>
            <dd>{data.cohort.cancelled}</dd>
            <dt>Gelmedi</dt>
            <dd>{data.cohort.noShow}</dd>
            <dt>Açık</dt>
            <dd>{data.cohort.open}</dd>
            <dt>İncelenmesi gereken</dt>
            <dd>{data.cohort.unresolved}</dd>
          </dl>
          <p>
            {data.cohort.dataState === "REVIEW_REQUIRED"
              ? "Eksik sonuç kanıtı mevcut. "
              : data.cohort.dataState === "NO_OBSERVED_BOOKINGS"
                ? "Oluşturulmuş randevu kaydı yok. "
                : ""}
            Bu henüz nihai dönüşüm oranı değildir; kanala veya gelire bağlanmaz.
          </p>
          <h4>Tekrar hizmet alma</h4>
          <p>
            {date(data.retention.since)} – {date(data.retention.boundary)} /{" "}
            {date(data.retention.boundary)} – {date(data.retention.until)}
          </p>
          <dl>
            <dt>Önceki dönem</dt>
            <dd>{data.retention.cohort}</dd>
            <dt>Tekrar hizmet alan</dt>
            <dd>{data.retention.returned}</dd>
            <dt>Bu dönemde tekrar hizmet almayan</dt>
            <dd>{data.retention.notReturnedInWindow}</dd>
            <dt>Tekrar hizmet alma oranı</dt>
            <dd>
              {data.retention.cohort
                ? (
                    (100 * data.retention.returned) /
                    data.retention.cohort
                  ).toFixed(1) + "%"
                : "Hesaplanamadı"}
            </dd>
          </dl>
          <p>Bu ölçüm müşteri kaybı veya pazarlama izni değildir.</p>
          <h4>Referans kayıtları</h4>
          <p>
            {date(data.referrals.since)} – {date(data.referrals.until)} · Toplam{" "}
            {data.referrals.total}
          </p>
          {data.referrals.states.map((x) => (
            <p key={x.state}>
              {g.labels[x.state]}: {x.count}
            </p>
          ))}
          <p>Güncel kayıt durumlarıdır; dönüşüm hunisi veya gelir değildir.</p>
        </>
      )}
      <h4>Talep gözlemleri</h4>
      <p>
        Son 20 kayıt; olaylar benzersiz müşterileri veya toplam talebi temsil
        etmez.
      </p>
      <label>
        Dönem
        <select
          disabled={busy}
          value={window}
          onChange={(e) => {
            setDemand(null);
            setWindow(e.target.value as g.DemandWindow);
          }}
        >
          {g.demandWindows.map((w, i) => (
            <option value={w} key={w}>
              Son {[7, 30, 90][i]} gün
            </option>
          ))}
        </select>
      </label>
      {btn("Talep verilerini yükle", async () => {
        setDemand(null);
        setDemand(await g.readDemandDashboard(api, businessId, window));
      })}
      {demand && (
        <>
          <p>{g.demandStates[demand.status]}</p>
          {demand.snapshot && (
            <p>
              {date(demand.snapshot.periodStart)} –{" "}
              {date(demand.snapshot.periodEnd)} · Hesaplama:{" "}
              {date(demand.snapshot.observedAt)}
            </p>
          )}
          {!demand.signals.length && (
            <p>Kayıtlı sinyal yok; talebin sıfır olduğu sonucuna varılamaz.</p>
          )}
          {demand.signals.map((s) => (
            <article key={s.id}>
              <p>
                {g.demandNames[s.signalType]} · {s.value} ·{" "}
                {g.demandSources[s.source]} · {g.demandStates[s.dataState]} ·{" "}
                {date(s.observedAt)}
              </p>
              {s.review && (
                <p>
                  Hizmet eşleşmesi talebi ·{" "}
                  {s.review === "REVIEWED" ? "İncelendi" : "İnceleme bekliyor"}
                </p>
              )}
              {s.review === "PENDING" &&
                btn("İncelendi olarak işaretle", async () => {
                  setDemand(null);
                  await g.reviewDemandSignal(api, demand, s.id);
                  setDemand(
                    await g.readDemandDashboard(api, businessId, window),
                  );
                })}
            </article>
          ))}
          <p>Tahminler gerçekleşmiş randevu, müşteri veya gelir değildir.</p>
        </>
      )}
      <AdDrafts
        key={businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <CampaignLinksPanel
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <h4>ORZELL Connect</h4>
      <p>
        Yalnızca yayında olduğu sunucudan doğrulanmış hizmetler paylaşılabilir.
        Müşteri verisi veya sonuç fotoğrafı içermez.
      </p>
      {!origin ? (
        <p>Güvenilir paylaşım adresi yapılandırılmadı.</p>
      ) : (
        <>
          {btn("Hizmetleri yükle", async () => {
            clearShare();
            setServiceId("");
            setProfessionalId("");
            setProfessionals([]);
            setServices(null);
            setServices(await g.readShareCandidates(api, businessId));
          })}
          {services && (
            <label>
              Hizmet
              <select
                disabled={busy}
                value={serviceId}
                onChange={(e) => {
                  clearShare();
                  setServiceId(e.target.value);
                  setProfessionalId("");
                  setProfessionals([]);
                }}
              >
                <option value="">Seçin</option>
                {services.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Paylaşım kanalı
            <select
              disabled={busy}
              value={channelId}
              onChange={(e) => {
                setChannelId(e.target.value);
                setApproved(false);
                setVerified(false);
                setNotice("");
              }}
            >
              <option value="">Genel bağlantı</option>
              {g.connectChannels.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {channel && (
            <p>
              Elle paylaşım · {channel.placements.join(" · ")}.{" "}
              {channel.guidance}
            </p>
          )}
          {professionals.length > 0 && (
            <label>
              Uzman
              <select
                disabled={busy}
                value={professionalId}
                onChange={(e) => {
                  const id = e.target.value;
                  setProfessionalId(id);
                  void run(() => prepare(id));
                }}
              >
                <option value="">Hizmete açık uzmanlar</option>
                {professionals.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName}
                  </option>
                ))}
              </select>
            </label>
          )}
          {serviceId && btn("Paylaşım bağlantısını hazırla", () => prepare())}
          {draft && (
            <article>
              <p>
                {draft.published.business.name} · {draft.published.service.name}{" "}
                · {draft.published.service.price}{" "}
                {draft.published.service.currency}
              </p>
              {draft.published.professionals.map((x) => (
                <p key={x.id}>
                  {x.displayName} · {x.price} {draft.published.service.currency}{" "}
                  · {x.durationMinutes} dakika
                </p>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={approved}
                  disabled={busy}
                  onChange={(e) => {
                    setApproved(e.target.checked);
                    setVerified(false);
                    setNotice("");
                  }}
                />
                Bu herkese açık hizmet bağlantısını paylaşmayı onaylıyorum.
              </label>
              {approved && verified && (
                <>
                  <label>
                    Doğrulanmış bağlantı
                    <input value={draft.url} readOnly />
                  </label>
                  <ServiceQr url={draft.url} />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        try {
                          if (typeof navigator.share === "function") {
                            await navigator.share({
                              title: draft.published.business.name,
                              text: draft.published.service.name,
                              url: draft.url,
                            });
                            setNotice(
                              "Paylaşım penceresi kapandı. Yayın durumu uygulamadan doğrulanamaz.",
                            );
                          } else {
                            await navigator.clipboard.writeText(draft.url);
                            setNotice("Hizmet bağlantısı kopyalandı.");
                          }
                        } catch (error) {
                          if (
                            error instanceof Error &&
                            error.name === "AbortError"
                          )
                            return;
                          setNotice(
                            "Bağlantıyı üstteki alandan seçip kopyalayın.",
                          );
                        }
                      })
                    }
                  >
                    Paylaş veya kopyala
                  </button>
                  <label>
                    Web sitesine eklemek için bağlantı kodu
                    <textarea
                      readOnly
                      value={g.serviceShareWebsiteLink(origin, draft.url)}
                    />
                  </label>
                </>
              )}
              <button
                type="button"
                disabled={busy || !approved}
                onClick={() =>
                  void run(async () => {
                    clearShare();
                    const current = await g.prepareServiceShare(api, origin, {
                      businessId,
                      serviceId,
                      ...(professionalId ? { professionalId } : {}),
                    });
                    if (!g.sameServiceShare(draft, current)) {
                      if (!professionalId)
                        setProfessionals(current.published.professionals);
                      setDraft(current);
                      setNotice("Yayın bilgileri değişti. Yeniden onaylayın.");
                      return;
                    }
                    setDraft(current);
                    setApproved(true);
                    setVerified(true);
                    setNotice(
                      "Güncel bağlantı doğrulandı. Bağlantıyı seçip kopyalayabilirsiniz.",
                    );
                  })
                }
              >
                Yayını tekrar doğrula
              </button>
            </article>
          )}
          {notice && <p role="status">{notice}</p>}
        </>
      )}
    </section>
  );
}
