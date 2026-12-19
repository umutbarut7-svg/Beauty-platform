"use client";
import { useFirstRead, Bars, localDay } from "./DailyBoard";
import { useState } from "react";
import { FinanceIntegrity } from "./FinanceIntegrity";
import { AICostOverview } from "./AICostOverview";
import { AccountingExport } from "./AccountingExport";
import { OperatingExpenses } from "./OperatingExpenses";
import { BusinessStaffFinance } from "./BusinessStaffFinance";
import { BusinessCashDesk } from "./BusinessCashDesk";
import {
  BusinessSales,
  type SaleAppointmentEntry,
  type SaleCustomerEntry,
} from "./BusinessSales";
import { ManualTenderComparison } from "./ManualTenderComparison";
import { SignedTenderComparison } from "./SignedTenderComparison";
import {
  businessInventory,
  dailyClose,
  financialReconciliation,
  financialForecast,
  tenderLinks,
  recoveryReview,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  writable: boolean;
  api: MvpApiClient;
  businessId: string;
  actorId: string;
  appointmentEntry?: SaleAppointmentEntry;
  retailEntry?: SaleCustomerEntry;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const money = (v: string | null | undefined, currency: string) =>
  v == null ? "—" : formatMinorUnits(v, currency);
const tenderName = (v: string | null) =>
  v === "CASH"
    ? "Nakit"
    : v === "POS"
      ? "POS"
      : v === "BANK_TRANSFER"
        ? "Havale"
        : "Bilinmiyor";
export function BusinessFinance({
  writable,
  api,
  businessId,
  actorId,
  appointmentEntry,
  retailEntry,
  timezone,
  busy,
  run,
}: Props) {
  const [summary, setSummary] =
    useState<financialReconciliation.RevenueSummary | null>(null);
  const [contribution, setContribution] = useState<Awaited<
    ReturnType<typeof businessInventory.readServiceContribution>
  > | null>(null);
  const [day, setDay] = useState(""),
    [daily, setDaily] = useState<dailyClose.DailyReport | null>(null);
  const [horizon, setHorizon] = useState<financialForecast.ForecastHorizon>(30),
    [forecast, setForecast] = useState<financialForecast.Forecast | null>(null);
  const [statementDay, setStatementDay] = useState(""),
    [method, setMethod] = useState<tenderLinks.Scope["method"]>("POS");
  const [links, setLinks] = useState<Awaited<
    ReturnType<typeof tenderLinks.readTenderLinks>
  > | null>(null);
  const [review, setReview] = useState<Awaited<
    ReturnType<typeof recoveryReview.readReviewQueue>
  > | null>(null);
  const [inspection, setInspection] =
    useState<recoveryReview.ReviewEvidence | null>(null);
  const [reviewDraft, setReviewDraft] =
      useState<recoveryReview.ReviewItem | null>(null),
    [reviewReason, setReviewReason] =
      useState<recoveryReview.ReviewReason | null>(null),
    [reviewNotice, setReviewNotice] = useState("");
  const btn = (label: string, action: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(action)}>
      {label}
    </button>
  );
  async function loadLinks(more = false) {
    const previous = more ? links : null;
    setLinks(null);
    const next = await tenderLinks.readTenderLinks(
      api,
      businessId,
      { day: statementDay, method },
      previous?.nextCursor ?? undefined,
    );
    const seen = new Set(previous?.items.map((v) => v.id) ?? []);
    setLinks({
      ...next,
      items: [
        ...(previous?.items ?? []),
        ...next.items.filter((v) => !seen.has(v.id)),
      ],
    });
  }
  async function loadReview(more = false) {
    const previous = more ? review : null;
    setReview(null);
    setInspection(null);
    setReviewDraft(null);
    setReviewReason(null);
    const next = await recoveryReview.readReviewQueue(
      api,
      businessId,
      previous?.nextCursor ?? undefined,
    );
    const seen = new Set(previous?.items.map((v) => v.id) ?? []);
    setReview({
      ...next,
      items: [
        ...(previous?.items ?? []),
        ...next.items.filter((v) => !seen.has(v.id)),
      ],
    });
  }
  const initial = useFirstRead(() =>
    financialReconciliation
      .readRevenueSummary(api, businessId)
      .then(setSummary),
  );
  const dailyInitial = useFirstRead(() =>
    dailyClose.readDailyClose(api, businessId).then(setDaily),
  );
  return (
    <div className="finance-grid">
      <section className="oz-daily-close">
        <h3 id="business-close" tabIndex={-1}>
          Gün sonu
        </h3>
        {dailyInitial === "reading" && (
          <p role="status">Günlük tahsilatlar yükleniyor…</p>
        )}
        {dailyInitial === "failed" && !daily && (
          <p role="alert">Günlük rapor alınamadı. Yeniden deneyin.</p>
        )}
        <label>
          İşletme günü
          <input
            type="date"
            value={day}
            disabled={busy || dailyInitial === "reading"}
            onChange={(e) => {
              setDay(e.target.value);
              setDaily(null);
            }}
          />
        </label>
        {dailyInitial !== "reading" &&
          btn(
            daily ? "Gün sonu raporunu yenile" : "Gün sonunu yükle",
            async () => {
              setDaily(null);
              setDaily(
                await dailyClose.readDailyClose(
                  api,
                  businessId,
                  day || undefined,
                ),
              );
            },
          )}
        {daily && (
          <>
            <p>{localDay(daily.day)}</p>
            {!daily.totals.length && <p>Bu gün finans kaydı yok.</p>}
            <a href="#business-manual-tender">
              {financialReconciliation.canCompareManualTenderDay(
                daily.day,
                daily.completedThrough,
              )
                ? "Bu günün POS / havale ön karşılaştırmasını aç"
                : "Tamamlanmış günün POS / havale ön karşılaştırmasını aç"}
            </a>
            <a href="#business-signed-tender">
              Bu günün imzalı ekstre karşılaştırmasını aç
            </a>
            {daily.totals.map((t) => (
              <article key={t.currency}>
                <div className="oz-daily-total">
                  <span>Günlük tahsilat · {t.currency}</span>
                  <strong>{money(t.collectedMinor, t.currency)}</strong>
                  <small>İade · {money(t.refundedMinor, t.currency)}</small>
                </div>
                <div className="oz-tender-cards">
                  {dailyClose.dailyTenderBreakdown(t).map((v) => (
                    <div key={v.method ?? "unknown"}>
                      <span>
                        {v.method === null
                          ? "Yöntemi bilinmeyen"
                          : tenderName(v.method)}
                      </span>
                      <strong>{money(v.collectedMinor, t.currency)}</strong>
                      <small>İade {money(v.refundedMinor, t.currency)}</small>
                    </div>
                  ))}
                </div>
                <details className="oz-daily-detail">
                  <summary>Gün sonu ayrıntıları · {t.currency}</summary>
                  <dl>
                    <dt>Tahsilat</dt>
                    <dd>{money(t.collectedMinor, t.currency)}</dd>
                    <dt>İade</dt>
                    <dd>{money(t.refundedMinor, t.currency)}</dd>
                    <dt>Komisyon</dt>
                    <dd>{money(t.commissionMinor, t.currency)}</dd>
                    <dt>Platform ücreti</dt>
                    <dd>{money(t.platformFeeMinor, t.currency)}</dd>
                    <dt>Kayıtlı indirim</dt>
                    <dd>{money(t.discountMinor, t.currency)}</dd>
                    <dt>Net kayıtlı gelir</dt>
                    <dd>{money(t.netMinor, t.currency)}</dd>
                    {t.operatingExpenseMinor !== null && (
                      <>
                        <dt>Net işletme gideri</dt>
                        <dd>{money(t.operatingExpenseMinor, t.currency)}</dd>
                      </>
                    )}
                  </dl>
                  {t.personnel && (
                    <p>
                      Hakediş {money(t.personnel.accruedMinor, t.currency)} ·
                      Ödenen {money(t.personnel.paidMinor, t.currency)} · Dönem
                      sonu ödenmemiş{" "}
                      {money(t.personnel.unpaidMinor, t.currency)}
                    </p>
                  )}
                  {t.staff.map((s) => (
                    <p key={s.actorId ?? "unknown"}>
                      {s.name ?? "Operatör bilinmiyor"} · {s.ticketCount}{" "}
                      adisyon · {money(s.collectedMinor, t.currency)} tahsilat ·{" "}
                      {money(s.refundedMinor, t.currency)} iade
                    </p>
                  ))}
                </details>
              </article>
            ))}
            {daily.shifts.map((s) => (
              <p key={s.id}>
                {s.carriedIn ? "Önceki günden devreden · " : ""}
                {s.closed ? "Kapalı" : "Gün sonunda açık"} kasa · Açılış{" "}
                {money(s.openingMinor, s.currency)} ·{" "}
                {s.openedByName ?? "Operatör bilinmiyor"}
                {s.closed && (
                  <>
                    {" "}
                    · Beklenen {money(s.expectedClosingMinor, s.currency)} ·
                    Sayılan {money(s.countedClosingMinor, s.currency)} · Fark{" "}
                    {money(s.closingVarianceMinor, s.currency)} ·{" "}
                    {s.closedByName ?? "Operatör bilinmiyor"}
                  </>
                )}
              </p>
            ))}
          </>
        )}
      </section>
      <section>
        <h3>Son 30 günlük gelir</h3>
        {initial === "reading" && (
          <p role="status">Gelir özeti hazırlanıyor…</p>
        )}
        <p>
          Kayıtlı finans hareketleri; banka bakiyesi veya işletme kârı değildir.
        </p>
        {initial !== "reading" &&
          btn(
            summary ? "Özeti yenile" : "Gelir özetini tekrar al",
            async () => {
              setSummary(null);
              setSummary(
                await financialReconciliation.readRevenueSummary(
                  api,
                  businessId,
                ),
              );
            },
          )}
        {summary && (
          <>
            <p>
              {localDay(summary.start)} –{" "}
              {localDay(
                new Date(Date.parse(summary.endExclusive) - 86400000)
                  .toISOString()
                  .slice(0, 10),
              )}
            </p>
            {!summary.fullHistoryPossible && (
              <p>İşletme geçmişi 30 günü kapsamıyor.</p>
            )}
            {!summary.totals.length && <p>Finans kaydı yok.</p>}
            {summary.totals.map((t) => (
              <div key={t.currency}>
                <div className="oz-kicker">Net kayıtlı gelir</div>
                <strong className="oz-number">
                  {money(t.netRevenueMinor, t.currency)}
                </strong>
                <Bars
                  title={"Tahsilat ve kesintiler · " + t.currency}
                  rows={[
                    ["Tahsilat", t.grossRevenueMinor],
                    ["İade", t.refundsMinor],
                    ["Komisyon", t.commissionMinor],
                    ["Platform", t.platformFeeMinor],
                  ].map(([label, value]) => ({
                    label: label!,
                    value: value!,
                    display: money(value!, t.currency),
                  }))}
                />
              </div>
            ))}
          </>
        )}
      </section>
      <section>
        <h3 id="business-service-contribution" tabIndex={-1}>
          Hizmet katkısı
        </h3>
        <p>
          Tamamlanan hizmetler · tahsilat, iade, sarf ve prim. Genel giderler
          hariç.
        </p>
        <div role="group" aria-label="Hizmet katkısı dönemi">
          {businessInventory.contributionPeriods.map(({ days, label }) => (
            <button
              key={days}
              type="button"
              aria-pressed={contribution?.days === days}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setContribution(null);
                  setContribution(
                    await businessInventory.readServiceContribution(
                      api,
                      businessId,
                      undefined,
                      days,
                    ),
                  );
                })
              }
            >
              {label}
            </button>
          ))}
        </div>
        {contribution && !contribution.items.length && (
          <p>Bu dönemde tamamlanmış hizmet bulunamadı.</p>
        )}
        {contribution?.hasMore && (
          <p>
            {contribution.items.length} hizmet ve para birimi grubu yüklendi.
            Toplam için kalan kayıtları yükleyin.
          </p>
        )}
        {contribution &&
          businessInventory.contributionTotals(contribution).map((group) => (
            <p key={"summary-" + group.currency}>
              {group.currency} · {group.completed} işlem ·{" "}
              {group.contribution === null
                ? group.incomplete + " hizmet grubunda eksik kayıt var."
                : "Toplam doğrudan katkı " +
                  (group.minorUnit === null
                    ? group.contribution + " alt birim"
                    : formatMinorUnits(
                        group.contribution,
                        group.currency,
                        group.minorUnit,
                      ))}
            </p>
          ))}
        {contribution?.items.map((row) => {
          const amount = (value: string | null) =>
            value === null
              ? "Eksik kayıt"
              : row.minorUnit === null
                ? `${value} ${row.currency} alt birim`
                : formatMinorUnits(value, row.currency, row.minorUnit);
          return (
            <article
              className="oz-service-margin"
              key={row.serviceId + ":" + row.currency}
            >
              <h4>
                {row.serviceName} · {row.completed} hizmet
              </h4>
              {row.contribution !== null &&
                row.materials !== null &&
                row.commission !== null &&
                BigInt(row.collected) > BigInt(row.refunded) &&
                BigInt(row.contribution) >= 0n && (
                  <div className="oz-allocation" aria-hidden="true">
                    {[row.materials, row.commission, row.contribution].map(
                      (value, i) => (
                        <span
                          key={i}
                          style={{
                            flexGrow: Number(
                              (BigInt(value) * 1000000n) /
                                (BigInt(row.collected) - BigInt(row.refunded)),
                            ),
                          }}
                        />
                      ),
                    )}
                  </div>
                )}
              <dl>
                <dt>Brüt hizmet bedeli</dt>
                <dd>{amount(row.gross)}</dd>
                <dt>İndirim</dt>
                <dd>{amount(row.discount)}</dd>
                {row.usage.length > 0 && (
                  <>
                    <dt>Kullanılan ürünler</dt>
                    <dd>
                      {row.usage
                        .map(
                          (x) =>
                            x.productName +
                            " · " +
                            x.quantity.replace(".", ",") +
                            " " +
                            x.unit,
                        )
                        .join(" / ")}
                    </dd>
                  </>
                )}
                <dt>Tahsilat</dt>
                <dd>{amount(row.collected)}</dd>
                <dt>İade</dt>
                <dd>{amount(row.refunded)}</dd>
                <dt className="oz-material">Sarf</dt>
                <dd>{amount(row.materials)}</dd>
                <dt className="oz-commission">Personel komisyonu</dt>
                <dd>{amount(row.commission)}</dd>
                <dt className="oz-profit">
                  Hizmet kârı (sabit giderler hariç)
                </dt>
                <dd>{amount(row.contribution)}</dd>
              </dl>
              {row.contribution === null && (
                <p>
                  İncelenecek kayıtlar · Tahsilat {row.missingCollection} · Sarf{" "}
                  {row.missingMaterials} · Komisyon {row.missingCommission}
                </p>
              )}
            </article>
          );
        })}
        {contribution?.hasMore &&
          btn("Daha fazla hizmet göster", async () => {
            setContribution(
              await businessInventory.moreServiceContribution(
                api,
                businessId,
                contribution,
              ),
            );
          })}
      </section>
      <AICostOverview
        key={"ai-" + actorId + ":" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <AccountingExport
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <OperatingExpenses
        writable={writable}
        key={"finance-" + actorId + ":" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      {writable ? (
        <>
          <BusinessCashDesk
            api={api}
            businessId={businessId}
            actorId={actorId}
            busy={busy}
            run={run}
          />
          <BusinessSales
            appointmentEntry={appointmentEntry}
            retailEntry={retailEntry}
            api={api}
            businessId={businessId}
            actorId={actorId}
            timezone={timezone}
            busy={busy}
            run={run}
          />
        </>
      ) : (
        <BusinessStaffFinance
          api={api}
          businessId={businessId}
          timezone={timezone}
          busy={busy}
          run={run}
          writable={false}
          onPrepare={() => {
            throw new Error("Salt okunur");
          }}
        />
      )}
      <section>
        <h3 id="business-forecast-heading" tabIndex={-1}>
          Finansal tahmin
        </h3>
        <p>
          Geçmiş kayıt ortalamasına dayalı öngörü; garanti veya doğrulanmış
          nakit akışı değildir.
        </p>
        <label>
          Tahmin süresi
          <select
            value={horizon}
            disabled={busy}
            onChange={(e) => {
              const n = Number(
                e.target.value,
              ) as financialForecast.ForecastHorizon;
              if (financialForecast.FORECAST_HORIZONS.includes(n)) {
                setHorizon(n);
                setForecast(null);
              }
            }}
          >
            {financialForecast.FORECAST_HORIZONS.map((n) => (
              <option key={n} value={n}>
                {n} gün
              </option>
            ))}
          </select>
        </label>
        {btn("Tahmini hesapla", async () => {
          setForecast(null);
          setForecast(
            await financialForecast.readForecast(api, businessId, horizon),
          );
        })}
        {forecast && (
          <>
            <p>
              Geçmiş: {forecast.historyStart} – {forecast.historyEndExclusive}{" "}
              (bitiş hariç)
            </p>
            {!forecast.forecasts.length && <p>Yeterli kayıt yok.</p>}
            {forecast.forecasts.map((t) => (
              <article key={t.currency}>
                <h4>{t.currency}</h4>
                {t.status === "AVAILABLE" ? (
                  <dl>
                    <dt>Tahmini brüt</dt>
                    <dd>{money(t.grossRevenueMinor, t.currency)}</dd>
                    <dt>Tahmini iade</dt>
                    <dd>{money(t.refundsMinor, t.currency)}</dd>
                    <dt>Tahmini kesintiler</dt>
                    <dd>{money(t.feesMinor, t.currency)}</dd>
                    <dt>Gider öncesi tahmini net gelir</dt>
                    <dd>{money(t.netRevenueMinor, t.currency)}</dd>
                    {t.operatingExpenseProjection && (
                      <>
                        <dt>Tahmini kayıtlı işletme gideri</dt>
                        <dd>
                          {money(
                            t.operatingExpenseProjection.expenseMinor,
                            t.currency,
                          )}
                        </dd>
                        <dt>Kayıtlı gider sonrası tahmini gelir</dt>
                        <dd>
                          {money(
                            t.operatingExpenseProjection.netAfterExpenseMinor,
                            t.currency,
                          )}
                        </dd>
                      </>
                    )}
                    {t.operatingExpenseProjection === null && (
                      <>
                        <dt>İşletme gideri tahmini</dt>
                        <dd>
                          Her iki geçmiş dönemde de gider kaydı gerekiyor.
                        </dd>
                      </>
                    )}
                  </dl>
                ) : (
                  <p>Yeterli veri yok.</p>
                )}
              </article>
            ))}
          </>
        )}
      </section>
      <section>
        <h3>Banka ve POS işlem bağlantıları</h3>
        <p>
          Manuel ekstre bağlantılarıdır; banka tarafından doğrulanmış işlem
          değildir.
        </p>
        <label>
          İşlem günü
          <input
            type="date"
            value={statementDay}
            disabled={busy}
            onChange={(e) => {
              setStatementDay(e.target.value);
              setLinks(null);
            }}
          />
        </label>
        <label>
          Yöntem
          <select
            value={method}
            disabled={busy}
            onChange={(e) => {
              setMethod(e.target.value === "POS" ? "POS" : "BANK_TRANSFER");
              setLinks(null);
            }}
          >
            <option value="POS">POS</option>
            <option value="BANK_TRANSFER">Havale</option>
          </select>
        </label>
        {btn("İşlem kayıtlarını yükle", () => loadLinks())}
        {links && (
          <>
            {!links.items.length && <p>Kayıt bulunamadı.</p>}
            {links.items.map((e) => (
              <p key={e.id}>
                {e.type === "CHARGE" ? "Tahsilat" : "İade"} ·{" "}
                {money(e.amountMinor, "TRY")} · {e.id} ·{" "}
                {e.linkStatus === "MANUALLY_LINKED"
                  ? "Manuel bağlantı"
                  : e.linkStatus === "REVIEW_REQUIRED"
                    ? "İnceleme gerekli"
                    : "Bağlantı yok"}
              </p>
            ))}
            {links.nextCursor &&
              btn("Daha eski işlemler", () => loadLinks(true))}
          </>
        )}
      </section>
      <FinanceIntegrity
        key={"integrity-" + actorId + ":" + businessId}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <ManualTenderComparison
        key={"manual-" + actorId + ":" + businessId + ":" + (daily?.day ?? "")}
        initialDay={daily?.day}
        completedThrough={daily?.completedThrough}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <SignedTenderComparison
        key={actorId + ":" + businessId + ":" + (daily?.day ?? "")}
        initialDay={daily?.day}
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      {writable && (
        <section>
          <h3>Bekleyen finansal işlemler</h3>
          <p>
            Yönetici incelemesi; finans ve üye yönetimi yetkileri gerektirir.
            Gönderilmiş olabilecek bir işlem iptal edilemez. Yalnızca kesin iç
            kayıt kanıtı varsa kurtarma tamamlanabilir.
          </p>
          {reviewNotice && <p role="status">{reviewNotice}</p>}
          {btn("Bekleyen işlemleri yükle", () => loadReview())}
          {review && (
            <>
              {!review.items.length && <p>Bekleyen işlem yok.</p>}
              {review.items.map((item) => (
                <article key={item.id}>
                  <p>
                    {item.kind} ·{" "}
                    {item.status === "PREPARED"
                      ? "Gönderilmedi"
                      : "Gönderilmiş olabilir"}{" "}
                    · {item.id} · Operatör {item.actorId}
                  </p>
                  {item.status === "PREPARED" &&
                    !reviewDraft &&
                    !inspection && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setReviewDraft(item);
                          setReviewReason(null);
                          setReviewNotice("");
                        }}
                      >
                        Hazırlığın iptalini değerlendir
                      </button>
                    )}
                  {item.status === "DISPATCHED" &&
                    !reviewDraft &&
                    !inspection &&
                    btn("İç kayıt kanıtını incele", async () => {
                      setInspection(null);
                      setReviewNotice("");
                      setInspection(
                        await recoveryReview.inspectRecoveryEvidence(
                          api,
                          businessId,
                          item,
                        ),
                      );
                    })}
                  {inspection?.id === item.id && (
                    <>
                      <p>
                        {inspection.status === "RECORDED"
                          ? "İç kayıt bulundu: " + inspection.resultId
                          : inspection.status === "NOT_FOUND"
                            ? "İç kayıt bulunamadı; işlemin gerçekleşmediği kanıtlanmış değildir."
                            : inspection.status === "MISMATCH"
                              ? "Kayıt uyuşmuyor."
                              : "Kanıt desteği yok."}{" "}
                        · Banka doğrulaması değildir.
                      </p>
                      {inspection.status === "RECORDED" ? (
                        btn(
                          "Mevcut kaydı onayla ve kurtarmayı tamamla",
                          async () => {
                            const evidence = inspection;
                            if (
                              !window.confirm(
                                "Yalnızca mevcut finans kaydının kurtarma durumu tamamlanacak; yeni para hareketi yapılmayacak. Onaylıyor musunuz?",
                              )
                            )
                              return;
                            setReview(null);
                            setInspection(null);
                            setReviewNotice(
                              "Sonuç belirsizse kuyruğu yenileyin; finansal işlemi tekrarlamayın.",
                            );
                            await recoveryReview.resolveRecordedReview(
                              api,
                              businessId,
                              item,
                              evidence,
                            );
                            await loadReview();
                            setReviewNotice(
                              "İç finans kaydı doğrulandı; kurtarma tamamlandı. Yeni para hareketi yapılmadı.",
                            );
                          },
                        )
                      ) : (
                        <p>İşlem kilidi korunuyor.</p>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setInspection(null)}
                      >
                        İncelemeyi kapat
                      </button>
                    </>
                  )}
                </article>
              ))}
              {review.nextCursor &&
                !reviewDraft &&
                !inspection &&
                btn("Daha eski bekleyen işlemler", () => loadReview(true))}
            </>
          )}
          {reviewDraft && (
            <article>
              <p>
                İptal edilecek gönderilmemiş hazırlık: {reviewDraft.id}.
                Fiziksel para hareketi geri alınmaz.
              </p>
              <label>
                İptal nedeni
                <select
                  disabled={busy}
                  value={reviewReason ?? ""}
                  onChange={(e) => {
                    const value = recoveryReview.REASONS.find(
                      (v) => v === e.target.value,
                    );
                    setReviewReason(value ?? null);
                  }}
                >
                  <option value="">Seçin</option>
                  <option value="OPERATOR_UNAVAILABLE">
                    Operatöre ulaşılamıyor
                  </option>
                  <option value="DUPLICATE_PREPARATION">
                    Tekrarlanan hazırlık
                  </option>
                  <option value="ENTRY_CORRECTION">Giriş düzeltmesi</option>
                </select>
              </label>
              <button
                type="button"
                disabled={busy || !reviewReason}
                onClick={() =>
                  void run(async () => {
                    if (
                      !reviewReason ||
                      !window.confirm(
                        "Yalnızca gönderilmemiş sunucu hazırlığı iptal edilsin mi?",
                      )
                    )
                      return;
                    const item = reviewDraft,
                      reason = reviewReason;
                    setReviewDraft(null);
                    setReviewReason(null);
                    setReview(null);
                    setReviewNotice(
                      "İptal sonucu belirsizse kuyruğu yeniden yükleyin.",
                    );
                    await recoveryReview.cancelPreparedReview(
                      api,
                      businessId,
                      item,
                      reason,
                    );
                    await loadReview();
                    setReviewNotice(
                      "Gönderilmemiş hazırlık iptal edildi; denetim kaydı oluşturuldu.",
                    );
                  })
                }
              >
                İptali onayla
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setReviewDraft(null);
                  setReviewReason(null);
                }}
              >
                Vazgeç
              </button>
            </article>
          )}
        </section>
      )}
    </div>
  );
}
