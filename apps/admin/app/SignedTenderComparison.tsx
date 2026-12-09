"use client";
import { useState } from "react";
import {
  signedTender as s,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
};
const money = (v: string | null) =>
  v === null ? "—" : formatMinorUnits(v, "TRY");
export function SignedTenderComparison({ api, businessId, busy, run }: Props) {
  const [enabled, setEnabled] = useState<boolean | null>(null),
    [day, setDay] = useState(""),
    [method, setMethod] = useState<"POS" | "BANK_TRANSFER">("POS"),
    [json, setJson] = useState("");
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof s.compareSignedTender>
  > | null>(null);
  return (
    <section aria-label="İmzalı finans kanıtı">
      <h3>İmzalı ekstre toplamlarının karşılaştırılması</h3>
      <p>
        Yalnızca önceden yapılandırılmış imzalayıcıya ait, kişisel veri
        içermeyen imzalı toplam özeti. Banka bağlantısı veya ödeme talimatı
        değildir. Sonuç kaydedilmez.
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setEnabled(null);
            setResult(null);
            setJson("");
            setEnabled(await s.signedTenderAvailable(api, businessId));
          })
        }
      >
        Kanıt doğrulama erişimini kontrol et
      </button>
      {enabled === false && (
        <p>Bu işletmede imzalı kanıt doğrulaması etkin değil.</p>
      )}
      {enabled === true && (
        <>
          <label>
            İşletme günü
            <input
              type="date"
              value={day}
              disabled={busy}
              onChange={(e) => {
                setResult(null);
                setJson("");
                setDay(e.target.value);
              }}
            />
          </label>
          <label>
            Yöntem
            <select
              value={method}
              disabled={busy}
              onChange={(e) => {
                setResult(null);
                setJson("");
                setMethod(e.target.value === "POS" ? "POS" : "BANK_TRANSFER");
              }}
            >
              <option value="POS">POS</option>
              <option value="BANK_TRANSFER">Havale</option>
            </select>
          </label>
          <label>
            İmzalı toplam özeti (JSON)
            <textarea
              maxLength={4096}
              autoComplete="off"
              value={json}
              disabled={busy}
              onChange={(e) => {
                setResult(null);
                setJson(e.target.value);
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || !day || !json.trim()}
            onClick={() =>
              void run(async () => {
                setResult(null);
                try {
                  setResult(
                    await s.compareSignedTender(
                      api,
                      businessId,
                      { day, method },
                      json,
                    ),
                  );
                } finally {
                  setJson("");
                }
              })
            }
          >
            İmzayı doğrula ve toplamları karşılaştır
          </button>
          {result && (
            <article>
              <p>
                {result.status === "TOTALS_MATCH"
                  ? "İmzalı brüt toplamlar eşleşiyor"
                  : result.status === "REVIEW_REQUIRED"
                    ? "Toplam farkı var; inceleme gerekli"
                    : "Kapsam veya hesaplama temeli yetersiz"}
              </p>
              <p>
                Yapılandırılmış imzalayıcı: {result.signerId} · Kanıt:{" "}
                {result.evidenceId} · Karşılaştırma:{" "}
                {new Date(result.comparedAt).toLocaleString("tr-TR", {
                  timeZone: result.timezone,
                })}
              </p>
              <dl>
                <dt>Kayıtlı tahsilat</dt>
                <dd>{money(result.ledgerCollectedMinor)}</dd>
                <dt>İmzalı tahsilat</dt>
                <dd>{money(result.observedCollectedMinor)}</dd>
                <dt>Kayıtlı iade</dt>
                <dd>{money(result.ledgerRefundedMinor)}</dd>
                <dt>İmzalı iade</dt>
                <dd>{money(result.observedRefundedMinor)}</dd>
                <dt>Tahsilat farkı</dt>
                <dd>{money(result.collectionVarianceMinor)}</dd>
                <dt>İade farkı</dt>
                <dd>{money(result.refundVarianceMinor)}</dd>
                <dt>Net fark</dt>
                <dd>{money(result.netVarianceMinor)}</dd>
              </dl>
              <p>
                İmza yalnızca yapılandırılmış anahtarla doğrulandı. Bankanın
                kimliği, tek tek işlemler ve hesap bakiyesi doğrulanmış
                sayılmaz; finans kayıtları değiştirilmedi.
              </p>
            </article>
          )}
        </>
      )}
    </section>
  );
}
