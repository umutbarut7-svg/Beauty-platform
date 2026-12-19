"use client";
import { useEffect, useRef, useState } from "react";
import {
  financialReconciliation as finance,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  initialDay?: string;
  completedThrough?: string;
};
const money = (value: string) => formatMinorUnits(value, "TRY");
export function ManualTenderComparison({
  api,
  businessId,
  busy,
  run,
  initialDay = "",
  completedThrough,
}: Props) {
  const safeInitialDay = finance.canCompareManualTenderDay(
    initialDay,
    completedThrough,
  )
    ? initialDay
    : "";
  const [form, setForm] = useState(() =>
    finance.emptyManualTenderForm(safeInitialDay),
  );
  const [result, setResult] = useState<finance.Comparison | null>(null);
  const [reading, setReading] = useState(false);
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setForm(finance.emptyManualTenderForm(safeInitialDay));
    setResult(null);
    setReading(false);
    setMessage("");
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, businessId, safeInitialDay, completedThrough]);
  const disabled = busy || reading;
  const dayReady = finance.canCompareManualTenderDay(
    form.day,
    completedThrough,
  );
  function change<K extends keyof finance.ManualTenderForm>(
    key: K,
    value: finance.ManualTenderForm[K],
  ) {
    if (locked.current) return;
    setForm((prior) => finance.changeManualTenderForm(prior, key, value));
    setResult(null);
    setMessage(
      (key === "day" || key === "method") &&
        form[key] !== value &&
        (form.evidenceId || form.collected || form.refunded)
        ? "Gün veya ödeme yöntemi değişti; önceki ekstre beyanı temizlendi."
        : "",
    );
  }
  async function compare() {
    if (locked.current || !dayReady) return;
    locked.current = true;
    const current = ++epoch.current;
    setReading(true);
    setResult(null);
    setMessage("");
    try {
      const value = await finance.compareTender(
        api,
        businessId,
        finance.prepareManualTenderComparison(form, completedThrough),
      );
      if (current === epoch.current) setResult(value);
    } catch (error) {
      if (current === epoch.current) {
        setMessage(
          "Ekstre karşılaştırması oluşturulamadı; tarihi ve tutarları kontrol edin.",
        );
        throw error;
      }
    } finally {
      if (current === epoch.current) {
        locked.current = false;
        setReading(false);
      }
    }
  }
  return (
    <section aria-label="Manuel POS ve havale karşılaştırması">
      <h3 id="business-manual-tender" tabIndex={-1}>
        Banka / POS ekstresi ön karşılaştırması
      </h3>
      <p>
        Tamamlanmış bir işletme günü için brüt tahsilat ve iadeleri ayrı girin;
        iade yoksa 0 yazın. Tutarlar kullanıcı beyanıdır. Ekstre doğrulanmaz
        veya saklanmaz; finans kayıtları değişmez.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled && dayReady) void run(compare);
        }}
      >
        <fieldset disabled={disabled}>
          <label>
            İşletme günü
            <input
              type="date"
              max={completedThrough}
              required
              value={form.day}
              onChange={(e) => change("day", e.target.value)}
            />
          </label>
          {completedThrough && (
            <>
              <p>
                Son tamamlanmış işletme günü: {completedThrough}. Açık gün
                karşılaştırılamaz.
              </p>
              {form.day !== completedThrough && (
                <button
                  type="button"
                  onClick={() => change("day", completedThrough)}
                >
                  Son tamamlanmış günü seç
                </button>
              )}
            </>
          )}
          {!dayReady && <p>Önce tamamlanmış bir işletme günü seçin.</p>}
          <label>
            Ödeme yöntemi
            <select
              disabled={!dayReady}
              value={form.method}
              onChange={(e) =>
                change(
                  "method",
                  e.target.value === "BANK_TRANSFER" ? "BANK_TRANSFER" : "POS",
                )
              }
            >
              <option value="POS">POS</option>
              <option value="BANK_TRANSFER">Havale</option>
            </select>
          </label>
          <label>
            Ekstre referansı (hesap numarası yazmayın)
            <input
              required
              disabled={!dayReady}
              maxLength={128}
              value={form.evidenceId}
              onChange={(e) => change("evidenceId", e.target.value)}
            />
          </label>
          <label>
            Ekstre tahsilat toplamı (TL)
            <input
              required
              disabled={!dayReady}
              inputMode="decimal"
              maxLength={20}
              value={form.collected}
              onChange={(e) => change("collected", e.target.value)}
            />
          </label>
          <label>
            Ekstre iade toplamı (TL)
            <input
              required
              disabled={!dayReady}
              inputMode="decimal"
              maxLength={20}
              value={form.refunded}
              onChange={(e) => change("refunded", e.target.value)}
            />
          </label>
          <label>
            Ekstre kapsamı
            <select
              disabled={!dayReady}
              value={form.coverage}
              onChange={(e) =>
                change(
                  "coverage",
                  e.target.value === "COMPLETE"
                    ? "COMPLETE"
                    : e.target.value === "PARTIAL"
                      ? "PARTIAL"
                      : "UNKNOWN",
                )
              }
            >
              <option value="UNKNOWN">Bilinmiyor</option>
              <option value="COMPLETE">Tam gün</option>
              <option value="PARTIAL">Kısmi</option>
            </select>
          </label>
          <label>
            Tutarın niteliği
            <select
              disabled={!dayReady}
              value={form.basis}
              onChange={(e) =>
                change(
                  "basis",
                  e.target.value === "GROSS_TRANSACTIONS"
                    ? "GROSS_TRANSACTIONS"
                    : e.target.value === "NET_SETTLEMENT"
                      ? "NET_SETTLEMENT"
                      : "UNKNOWN",
                )
              }
            >
              <option value="UNKNOWN">Bilinmiyor</option>
              <option value="GROSS_TRANSACTIONS">Brüt işlemler</option>
              <option value="NET_SETTLEMENT">Net banka ödemesi</option>
            </select>
          </label>
          <button type="submit" disabled={!dayReady}>
            {reading ? "Hesaplanıyor…" : "Ön karşılaştırmayı hesapla"}
          </button>
        </fieldset>
      </form>
      {message && <p role="alert">{message}</p>}
      {result && (
        <div role="status">
          <p>
            {result.day} · {result.timezone}
          </p>
          <p>
            {result.status === "MANUAL_TOTALS_EQUAL"
              ? "Girilen toplamlar eşit — harici kanıt doğrulanmadı."
              : result.status === "REVIEW_REQUIRED"
                ? "İnceleme gerekli"
                : "Karşılaştırma için yeterli kanıt yok"}
          </p>
          <dl>
            <dt>ORZELL tahsilat</dt>
            <dd>{money(result.ledgerCollectedMinor)}</dd>
            <dt>Ekstre tahsilat beyanı</dt>
            <dd>{money(result.observedCollectedMinor)}</dd>
            <dt>ORZELL iade</dt>
            <dd>{money(result.ledgerRefundedMinor)}</dd>
            <dt>Ekstre iade beyanı</dt>
            <dd>{money(result.observedRefundedMinor)}</dd>
            <dt>Ödeme yöntemi bilinmeyen kayıt sayısı</dt>
            <dd>{result.unknownTenderCount}</dd>
            {result.collectionVarianceMinor !== null && (
              <>
                <dt>Tahsilat farkı (ekstre − ORZELL)</dt>
                <dd>{money(result.collectionVarianceMinor)}</dd>
              </>
            )}
            {result.refundVarianceMinor !== null && (
              <>
                <dt>İade farkı (ekstre − ORZELL)</dt>
                <dd>{money(result.refundVarianceMinor)}</dd>
              </>
            )}
          </dl>
          <p>
            İşlem bazında banka eşleştirmesi yapılmadı; finans kaydı
            değiştirilmedi.
          </p>
        </div>
      )}
    </section>
  );
}
