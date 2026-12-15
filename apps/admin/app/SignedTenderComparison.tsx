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
  initialDay?: string;
};
const money = (v: string | null) =>
  v === null ? "—" : formatMinorUnits(v, "TRY");
export function SignedTenderComparison({
  api,
  businessId,
  busy,
  run,
  initialDay = "",
}: Props) {
  const [methods, setMethods] = useState<s.TenderMethod[] | null>(null),
    [day, setDay] = useState(initialDay),
    [method, setMethod] = useState<s.TenderMethod>("POS"),
    [json, setJson] = useState("");
  const [result, setResult] = useState<Awaited<
    ReturnType<typeof s.compareSignedTender>
  > | null>(null);
  const [terminal, setTerminal] =
    useState<Awaited<ReturnType<typeof s.checkTokenxTerminal>>>();
  const [fiscal, setFiscal] =
    useState<Awaited<ReturnType<typeof s.readTokenxFiscalParameters>>>();
  return (
    <section aria-label="İmzalı finans kanıtı">
      <h3 id="business-signed-tender" tabIndex={-1}>
        İmzalı ekstre toplamlarının karşılaştırılması
      </h3>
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
            setMethods(null);
            setResult(null);
            setJson("");
            const available = await s.signedTenderMethods(api, businessId);
            setMethods(available);
            setMethod(available[0] ?? "POS");
          })
        }
      >
        Kanıt doğrulama erişimini kontrol et
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setTerminal(undefined);
            setTerminal(await s.checkTokenxTerminal(api, businessId));
          })
        }
      >
        TokenX pilot terminalini sorgula
      </button>
      {terminal && (
        <p role="status">
          {terminal.status === "UNCONFIGURED"
            ? "TokenX pilot sorgusu bu işletmede kapalı."
            : "Yapılandırılmış terminal doğrulandı · " +
              (terminal.mode === "LIST"
                ? "Sepet listeleme"
                : "Anlık sepet modu") +
              ". Ödeme veya mutabakat durumu değişmedi."}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setFiscal(undefined);
            setFiscal(await s.readTokenxFiscalParameters(api, businessId));
          })
        }
      >
        TokenX vergi kısımlarını sorgula
      </button>
      {fiscal?.status === "UNCONFIGURED" && (
        <p role="status">TokenX vergi kısımları pilot sorgusu kapalı.</p>
      )}
      {fiscal?.status === "FISCAL_PARAMETERS_READ" && (
        <ul aria-label="TokenX terminal vergi kısımları">
          {fiscal.sections.map(({ sectionNo, taxBasisPoints }) => (
            <li key={sectionNo}>
              Kısım {sectionNo} · KDV %
              {(taxBasisPoints / 100).toLocaleString("tr-TR")}
            </li>
          ))}
        </ul>
      )}
      {methods?.length === 0 && (
        <p>Bu işletmede imzalı kanıt doğrulaması etkin değil.</p>
      )}
      {methods && methods.length > 0 && (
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
              {methods.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {candidate === "POS" ? "POS" : "Havale"}
                </option>
              ))}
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
                    : result.unknownTenderCount &&
                        result.unknownTenderCount !== "0"
                      ? "Ödeme yöntemi belirtilmemiş kayıtlar var"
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
