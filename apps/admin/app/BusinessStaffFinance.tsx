"use client";
import { useFirstRead, Bars } from "./DailyBoard";
import { useState } from "react";
import {
  staffFinance as s,
  type salesRecovery as r,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  writable: boolean;
  onPrepare: (command: r.StaffRecoveryCommand) => void;
};
const money = (n: string, currency: string) => formatMinorUnits(n, currency);
export function BusinessStaffFinance({
  api,
  businessId,
  timezone,
  busy: parentBusy,
  run,
  writable,
  onPrepare,
}: Props) {
  const [month, setMonth] = useState(""),
    [report, setReport] = useState<s.StaffReport | null>(null),
    [staffId, setStaffId] = useState("");
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof s.readEarnings>
  > | null>(null);
  const [reason, setReason] = useState(""),
    [percent, setPercent] = useState(""),
    [bonus, setBonus] = useState("");
  const [paymentId, setPaymentId] = useState(""),
    [method, setMethod] = useState<"CASH" | "BANK_TRANSFER">("CASH"),
    [reference, setReference] = useState(""),
    [notice, setNotice] = useState("");
  const staff = report?.rows.find((x) => x.staffId === staffId);
  const payment = history?.items.find(
    (x) => x.id === paymentId && !x.payment && x.currency === "TRY",
  );
  const enabled =
    writable && !!report?.canManage && !!staff && history?.currency === "TRY";
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  function resetDetails() {
    setHistory(null);
    setPaymentId("");
    setReference("");
    setReason("");
    setPercent("");
    setBonus("");
    setNotice("");
  }
  async function loadReport() {
    resetDetails();
    setStaffId("");
    setReport(null);
    const next = await s.readStaffReport(api, businessId, month || undefined);
    if (next.timezone !== timezone) throw new Error("Staff timezone mismatch");
    setReport(next);
  }
  async function loadHistory(more = false) {
    if (!staffId || (more && !history?.nextCursor)) return;
    const prior = more ? history : null;
    if (!more) resetDetails();
    const next = await s.readEarnings(
      api,
      businessId,
      staffId,
      prior?.nextCursor ?? undefined,
    );
    if (prior && prior.currency !== next.currency)
      throw new Error("Staff currency changed");
    const seen = new Set(prior?.items.map((x) => x.id) ?? []);
    if (next.items.some((x) => seen.has(x.id)))
      throw new Error("Hakediş listesi değişti. Yenileyin.");
    setHistory({
      ...next,
      items: [...(prior?.items ?? []), ...next.items],
      candidates: prior?.candidates ?? next.candidates,
    });
  }
  function prepare(input: s.StaffFinanceInput) {
    if (!enabled || !report || !history || busy) return;
    try {
      const command = s.prepareStaffFinance(report, staffId, history, input);
      setNotice("");
      onPrepare(command);
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Personel işlemi geçersiz.",
      );
    }
  }
  const initial = useFirstRead(() => loadReport());
  const busy = parentBusy || initial === "reading";
  return (
    <section aria-label="Personel finans yönetimi">
      {initial === "failed" && !report && (
        <p role="alert">
          Personel raporu alınamadı. Bağlantıyı kontrol edip tekrar deneyin.
        </p>
      )}
      {initial === "reading" && <p role="status">Kayıtlar hazırlanıyor…</p>}
      <h3 id="business-earnings" tabIndex={-1}>
        Personel kazançları ve komisyon
      </h3>
      <p>
        Tahmini komisyon, kesinleşmiş hakediş ve gerçek ödeme farklı
        kayıtlardır. İşlem kaydından sonra güncel raporu tekrar yükleyin.
      </p>
      <label>
        Rapor ayı
        <input
          type="month"
          value={month}
          disabled={busy}
          onChange={(e) => {
            setMonth(e.target.value);
            setReport(null);
            setStaffId("");
            resetDetails();
          }}
        />
      </label>
      {btn(month ? "Seçili ayı göster" : "Raporu yenile", loadReport)}
      {notice && <p role="status">{notice}</p>}
      {report && (
        <>
          <p>
            {new Date(report.month + "-01T12:00:00Z").toLocaleDateString(
              "tr-TR",
              { month: "long", year: "numeric", timeZone: "UTC" },
            )}
          </p>
          {!report.canManage && <p>Yalnızca görüntüleme yetkisi.</p>}
          {!report.rows.length && <p>Personel kaydı yok.</p>}
          {report.rows.length > 0 && (
            <Bars
              title="Tamamlanan hizmetler · ilk 5"
              rows={[...report.rows]
                .sort((a, b) => b.completed - a.completed)
                .slice(0, 5)
                .map((x) => ({ label: x.name, value: String(x.completed) }))}
            />
          )}
          {report.rows.map((x) => (
            <article key={x.staffId}>
              <h4>
                {x.name}
                {x.isActive ? "" : " (pasif)"}
              </h4>
              <p>
                {x.completed} tamamlanan hizmet · Oran:{" "}
                {x.currentRate === null
                  ? "Tanımlı değil"
                  : "%" +
                    (x.currentRate / 100).toLocaleString("tr-TR", {
                      minimumFractionDigits: 2,
                    })}
              </p>
              {x.totals.map((t) => (
                <p key={t.currency}>
                  Hizmet bedeli {money(t.completedServiceMinor, t.currency)} ·
                  Tahmini komisyon {money(t.commissionPreviewMinor, t.currency)}{" "}
                  · Oranı olmayan hizmet {t.withoutRate}
                </p>
              ))}
              {x.posted.map((t) => (
                <p key={t.currency}>
                  Kesin hakediş {money(t.accruedMinor, t.currency)} · Ödenen{" "}
                  {money(t.paidMinor, t.currency)} · Dönem sonu ödenmemiş{" "}
                  {money(t.unpaidMinor, t.currency)} · Brüt ürün adisyonu
                  (komisyon değil) {money(t.productMinor, t.currency)}
                </p>
              ))}
              <button
                type="button"
                disabled={busy}
                aria-pressed={staffId === x.staffId}
                onClick={() => {
                  resetDetails();
                  setStaffId(x.staffId);
                }}
              >
                Personeli seç
              </button>
            </article>
          ))}
        </>
      )}
      {staff && (
        <article>
          <h4>{staff.name} · Hakediş geçmişi</h4>
          {btn("Hakedişleri yükle", () => loadHistory())}
          {report?.canManage && !writable && (
            <p>
              Yeni kayıt için ortak satış kurtarma durumunun açık olması
              gerekir. Bekleyen işlem veya taslak varsa önce onu çözün.
            </p>
          )}
          {history && (
            <>
              {history.items.map((e) => (
                <article key={e.id}>
                  <p>
                    {e.reason} · {money(e.amountMinor, e.currency)} ·{" "}
                    {new Date(e.createdAt).toLocaleString("tr-TR", {
                      timeZone: timezone,
                    })}
                  </p>
                  <p>
                    {e.payment
                      ? "Ödendi · " +
                        (e.payment.method === "CASH" ? "Nakit" : "Havale") +
                        " · " +
                        e.payment.reference
                      : "Ödenmedi"}
                  </p>
                  {enabled && !e.payment && e.currency === "TRY" && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setPaymentId(e.id);
                        setReference("");
                      }}
                    >
                      Ödeme kaydı hazırla
                    </button>
                  )}
                </article>
              ))}
              {history.nextCursor &&
                btn("Daha eski hakedişler", () => loadHistory(true))}
              {enabled && (
                <>
                  <h5>Komisyon hakedişi adayları</h5>
                  {!history.candidates.length && (
                    <p>Yeni komisyon adayı bulunamadı.</p>
                  )}
                  {history.candidates.map((c) => (
                    <p key={c.id}>
                      {c.label} ·{" "}
                      {new Date(c.completedAt).toLocaleString("tr-TR", {
                        timeZone: timezone,
                      })}{" "}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          prepare({ kind: "commission", appointmentId: c.id })
                        }
                      >
                        Geçerli geçmiş orandan hakediş hazırla
                      </button>
                    </p>
                  ))}
                  {staff.isActive && (
                    <>
                      <label>
                        İşlem nedeni
                        <textarea
                          maxLength={500}
                          disabled={busy}
                          value={reason}
                          onChange={(e) => setReason(e.target.value)}
                        />
                      </label>
                      <label>
                        Yeni komisyon oranı (%)
                        <input
                          inputMode="decimal"
                          maxLength={6}
                          disabled={busy}
                          value={percent}
                          onChange={(e) => setPercent(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || !reason.trim() || !percent.trim()}
                        onClick={() =>
                          prepare({ kind: "rate", percent, reason })
                        }
                      >
                        Yeni oranı hazırla
                      </button>
                      <label>
                        Prim tutarı (TL)
                        <input
                          inputMode="decimal"
                          maxLength={20}
                          disabled={busy}
                          value={bonus}
                          onChange={(e) => setBonus(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || !reason.trim() || !bonus.trim()}
                        onClick={() =>
                          prepare({ kind: "bonus", amount: bonus, reason })
                        }
                      >
                        Prim kaydı hazırla
                      </button>
                    </>
                  )}
                  {payment && (
                    <article>
                      <p>
                        Ödenen hakedişin tamamı:{" "}
                        {money(payment.amountMinor, "TRY")} · {payment.id}
                      </p>
                      <label>
                        Yöntem
                        <select
                          disabled={busy}
                          value={method}
                          onChange={(e) =>
                            setMethod(
                              e.target.value === "BANK_TRANSFER"
                                ? "BANK_TRANSFER"
                                : "CASH",
                            )
                          }
                        >
                          <option value="CASH">Nakit</option>
                          <option value="BANK_TRANSFER">Havale</option>
                        </select>
                      </label>
                      <label>
                        Makbuz / dekont referansı
                        <input
                          maxLength={128}
                          disabled={busy}
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                        />
                      </label>
                      <button
                        type="button"
                        disabled={busy || !reference.trim()}
                        onClick={() =>
                          prepare({
                            kind: "payment",
                            earningId: payment.id,
                            method,
                            reference,
                          })
                        }
                      >
                        Ödeme önizlemesini hazırla
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPaymentId("")}
                      >
                        Vazgeç
                      </button>
                    </article>
                  )}
                </>
              )}
            </>
          )}
        </article>
      )}
    </section>
  );
}
