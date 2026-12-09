"use client";
import { useState } from "react";
import {
  SEMANTIC_PILOT_TERMS,
  type MvpApiClient,
  type SemanticMatches,
  type SemanticPilotCapability,
  type SemanticPilotCatalog,
  type SemanticPilotTerm,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

export function SemanticPilotPanel({ api, businessId, busy, run }: Props) {
  const [capability, setCapability] = useState<SemanticPilotCapability | null>(
    null,
  );
  const [result, setResult] = useState<SemanticMatches | null>(null);
  const [notice, setNotice] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [catalog, setCatalog] = useState<SemanticPilotCatalog | null>(null);
  const [indexNotice, setIndexNotice] = useState("");
  const path =
    "/mvp/v1/businesses/" + encodeURIComponent(businessId) + "/ai-match";
  const options = SEMANTIC_PILOT_TERMS.filter((term) =>
    capability?.terms.includes(term),
  );

  async function check() {
    setResult(null);
    setCapability(null);
    setCatalog(null);
    setIndexNotice("");
    setNotice("");
    try {
      const endpoint = path + "/pilot";
      const status = await api.request<SemanticPilotCapability>(endpoint);
      setCapability(status);
    } catch (error) {
      setNotice("Pilot ayarları doğrulanamadı.");
      throw error;
    }
  }

  async function loadCatalog() {
    setCatalog(null);
    setIndexNotice("");
    const response = await api.request<SemanticPilotCatalog>(
      path + "/pilot/catalog",
    );
    setCatalog(response);
  }

  async function index(serviceId: string) {
    const item = catalog?.items.find((row) => row.serviceId === serviceId);
    if (!capability?.configured || blocked || !item?.approved) return;
    setIndexNotice("");
    try {
      const response = await api.request<{ status: string; jobId: string }>(
        "/mvp/v1/businesses/" +
          encodeURIComponent(businessId) +
          "/services/" +
          encodeURIComponent(serviceId) +
          "/semantic-index",
        "POST",
        { idempotencyKey: item.digest },
      );
      setIndexNotice(
        response.status === "SUCCEEDED"
          ? "İndeksleme işi tamamlanmış görünüyor."
          : "İş durumu: " + response.status + ". İstek kabulü sonuç değildir.",
      );
    } catch (error) {
      setBlocked(true);
      setIndexNotice("İstek doğrulanamadı. Otomatik tekrar yapılmadı.");
      throw error;
    }
  }

  async function search(term: SemanticPilotTerm) {
    if (!capability?.configured || blocked || !options.includes(term)) return;
    setNotice("");
    setResult(null);
    try {
      const response = await api.request<SemanticMatches>(
        path,
        "POST",
        { query: term },
        { timeoutMs: 45000 },
      );
      setResult(response);
    } catch (error) {
      // Never automatically repeat a request that may have incurred cost.
      setBlocked(true);
      setNotice(
        "İstek tamamlanamadı. Otomatik tekrar yapılmadı; yeni istekler bu oturumda durduruldu.",
      );
      throw error;
    }
  }

  return (
    <article aria-label="AI hizmet eşleştirme pilotu">
      <h4>AI hizmet eşleştirme pilotu</h4>
      <p>
        Yalnızca seçilen hizmet terimi gönderilir. Müşteri adı, iletişim bilgisi
        veya fotoğraf gönderilmez.
      </p>
      <button type="button" disabled={busy} onClick={() => void run(check)}>
        Pilot durumunu kontrol et
      </button>
      {capability && !capability.configured && (
        <p>Bu işletme için pilot ayarları etkin değil.</p>
      )}
      {capability?.configured && (
        <>
          <p>
            Pilot ayarları etkin. Bu bilgi sağlayıcı bağlantısını veya harcama
            bütçesini doğrulamaz. Her hizmet seçimi bir AI isteği başlatabilir.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(loadCatalog)}
          >
            Hizmet kataloğunu incele
          </button>
          {catalog && (
            <section aria-label="AI katalog incelemesi">
              <p>
                Yalnızca operatör tarafından onaylanmış tam katalog metni
                indekslenebilir. Onay bu ekrandan değiştirilemez. Her indeksleme
                isteği AI maliyeti oluşturabilir.
              </p>
              {catalog.truncated && <p>İlk 50 hizmet gösteriliyor.</p>}
              {catalog.items.map((item) => (
                <div key={item.serviceId}>
                  <h5>{item.name}</h5>
                  <p>{item.approved ? "Onaylı" : "Onay gerekli"}</p>
                  <details>
                    <summary>Gönderilecek metin ve inceleme kodu</summary>
                    <p>{item.outboundText}</p>
                    <code>{item.digest}</code>
                  </details>
                  <button
                    type="button"
                    disabled={busy || blocked || !item.approved}
                    onClick={() => void run(() => index(item.serviceId))}
                  >
                    AI indeksleme isteği oluştur
                  </button>
                </div>
              ))}
              {indexNotice && <p role="status">{indexNotice}</p>}
            </section>
          )}
          {options.map((term) => (
            <button
              type="button"
              key={term}
              disabled={busy || blocked}
              onClick={() => void run(() => search(term))}
            >
              {term}
            </button>
          ))}
        </>
      )}
      {notice && <p role="alert">{notice}</p>}
      {result && (
        <div role="status">
          {result.status === "NO_MATCH" || !result.items.length ? (
            <p>Eşleşen hizmet bulunamadı.</p>
          ) : (
            result.items.map((item) => (
              <p key={item.businessId + ":" + item.serviceId}>
                {item.serviceName} · {item.businessName}
              </p>
            ))
          )}
          <p>
            Katalog eşleşmesidir; uygun randevu veya hizmet sonucu garantisi
            değildir.
          </p>
        </div>
      )}
    </article>
  );
}
