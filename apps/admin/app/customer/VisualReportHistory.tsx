"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeConsultations,
  activeWindow,
  confirmWithdrawal,
  visibleVisualReport,
  VISUAL_AREAS,
  type MvpApiClient,
  type MvpVisualSession,
  type MvpVisualSessionSummary,
  type VisualArea,
} from "@beauty-platform/types";
import { VisualReportText } from "./VisualReportText";
import { DesiredLookHistory } from "./DesiredLookHistory";
import { VisualExpertOptions } from "./VisualExpertOptions";
import { VisualAnalysisPanel } from "./VisualAnalysisPanel";
import type { CareSuggestion } from "./PrivateCarePanel";
import type { VisualPrivacyOperation } from "./VisualPermissionCenter";
import type { CustomerBookingOffer } from "./CustomerBooking";

const labels: Record<VisualArea, string> = {
  HAIR: "Saç",
  SKIN: "Cilt",
  NAIL: "Tırnak",
};
type Props = {
  api: MvpApiClient;
  bookingSetting?: string;
  onOffer: (offer: CustomerBookingOffer) => void;
  privacyOperation: VisualPrivacyOperation;
  onCareSuggestion: (value: CareSuggestion) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
type OpenReport = {
  id: string;
  expiresAt: string;
  consentId: string;
  status: "PLAN" | "NEEDS_INFORMATION";
  output: NonNullable<MvpVisualSession["output"]>;
  session: MvpVisualSession;
};

export function VisualReportHistory({
  api,
  busy,
  run,
  privacyOperation,
  onCareSuggestion,
  bookingSetting,
  onOffer,
}: Props) {
  const [area, setArea] = useState<VisualArea>("HAIR");
  const [items, setItems] = useState<MvpVisualSessionSummary[] | null>(null);
  const [selected, setSelected] = useState<OpenReport | null>(null);
  const [resume, setResume] = useState<MvpVisualSessionSummary>();
  const generation = useRef(0);
  useEffect(() => {
    const clear = () => {
      generation.current++;
      setSelected(null);
      setResume(undefined);
      setItems(null);
    };
    const hide = () => {
      if (document.visibilityState !== "visible") clear();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", clear);
    return () => {
      generation.current++;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, []);

  useEffect(() => {
    if (!items?.length) return;
    const firstExpiry = Math.min(
      ...items.map((item) => Date.parse(item.expiresAt)),
    );
    const timer = window.setTimeout(
      () => {
        generation.current++;
        setItems(null);
        setSelected(null);
        setResume(undefined);
      },
      Math.max(0, Math.min(2_147_483_647, firstExpiry - Date.now())),
    );
    return () => window.clearTimeout(timer);
  }, [items]);
  useEffect(() => {
    if (!selected) return;
    const delay = Math.max(
      0,
      Math.min(2_147_483_647, Date.parse(selected.expiresAt) - Date.now()),
    );
    const timer = window.setTimeout(() => setSelected(null), delay);
    return () => window.clearTimeout(timer);
  }, [selected]);

  async function refresh(nextArea: VisualArea) {
    const epoch = ++generation.current;
    setItems(null);
    setSelected(null);
    const raw = await api.request<unknown>(
      "/mvp/v1/visual/sessions?area=" + nextArea,
    );
    if (epoch === generation.current && document.visibilityState === "visible")
      setItems(activeConsultations(raw, nextArea));
  }
  async function open(item: MvpVisualSessionSummary) {
    const epoch = ++generation.current;
    setSelected(null);
    const result = await api.request<MvpVisualSession>(
      "/mvp/v1/visual/sessions/" +
        encodeURIComponent(item.id) +
        "?area=" +
        area,
    );
    const output = visibleVisualReport(result, Date.now(), area);
    if (
      !output ||
      result.id !== item.id ||
      Date.parse(result.expiresAt) > Date.parse(item.expiresAt) ||
      !activeWindow(item.expiresAt)
    )
      throw new Error("Görsel rapor doğrulanamadı.");
    if (epoch === generation.current && document.visibilityState === "visible")
      setSelected({
        id: item.id,
        expiresAt: result.expiresAt,
        consentId: item.consentId,
        status: output.status,
        output,
        session: {
          id: result.id,
          area: result.area,
          attempts: result.attempts,
          status: output.status,
          expiresAt: result.expiresAt,
          provider: result.provider,
          model: result.model,
          output,
        },
      });
  }

  return (
    <section aria-label="Aktif görsel AI raporlarım">
      <h3>Görsel AI raporlarım</h3>
      <p>
        Saç, cilt ve tırnak danışmanlıklarını başlat veya geçerli raporlarını
        görüntüle.
      </p>
      <div className="passport-visit-actions">
        {VISUAL_AREAS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={area === value}
            disabled={busy}
            onClick={() => {
              setArea(value);
              setResume(undefined);
              setItems(null);
              setSelected(null);
              void run(() => refresh(value));
            }}
          >
            {labels[value]}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => refresh(area))}
        >
          Raporları {items === null ? "göster" : "yenile"}
        </button>
        {items !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setItems(null);
              setSelected(null);
            }}
          >
            Kapat
          </button>
        )}
      </div>
      <VisualAnalysisPanel
        key={area + ":" + (resume?.id ?? "new")}
        api={api}
        area={area}
        busy={busy}
        run={run}
        privacyOperation={privacyOperation}
        onCareSuggestion={onCareSuggestion}
        bookingSetting={bookingSetting}
        onOffer={onOffer}
        historyItems={items}
        resume={resume}
        onHistory={() => refresh(area)}
        onClose={() => setResume(undefined)}
      />
      {items?.length === 0 && (
        <p>Bu alanda geçerli görsel danışmanlık bulunmuyor.</p>
      )}
      {items?.map((item) => (
        <article className="passport-visit-card" key={item.id}>
          <p>
            {item.intent} · {item.target}
          </p>
          <p>
            {new Date(item.createdAt).toLocaleDateString("tr-TR")} · Geçerlilik:{" "}
            {new Date(item.expiresAt).toLocaleString("tr-TR")}
          </p>
          {["PLAN", "NEEDS_INFORMATION"].includes(item.status) ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => open(item))}
            >
              Raporu aç
            </button>
          ) : (
            <p>
              {item.status === "FAILED"
                ? "Analiz tamamlanamadı."
                : "Analiz sonucu henüz oluşmadı."}
            </p>
          )}
          {item.status !== "PLAN" && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSelected(null);
                setResume(item);
              }}
            >
              Danışmanlığı sürdür
            </button>
          )}
          {selected?.id === item.id && activeWindow(selected.expiresAt) && (
            <>
              <h4>AI ön değerlendirmesi</h4>
              <VisualReportText
                report={selected.output}
                area={area}
                status={selected.status}
                onPlanStep={
                  !busy && selected.status === "PLAN"
                    ? (step) =>
                        onCareSuggestion({
                          area,
                          step,
                          expiresAt: selected.expiresAt,
                          sessionId: selected.id,
                          attempts: selected.session.attempts,
                        })
                    : undefined
                }
              />
              {selected.status === "PLAN" && (
                <>
                  <VisualExpertOptions
                    key={selected.id + ":self:" + selected.session.attempts}
                    api={api}
                    session={selected.session}
                    busy={busy}
                    run={run}
                    bookingSetting={bookingSetting}
                    onOffer={onOffer}
                  />
                  <DesiredLookHistory
                    key={selected.id + ":" + selected.session.attempts}
                    api={api}
                    session={selected.session}
                    sourceConsentId={selected.consentId}
                    privacyOperation={privacyOperation}
                    busy={busy}
                    run={run}
                    bookingSetting={bookingSetting}
                    onOffer={onOffer}
                  />
                </>
              )}
              {selected.status === "NEEDS_INFORMATION" && (
                <>
                  <h4>Eksik bilgi</h4>
                  <ul>
                    {selected.output.questions.map((value, index) => (
                      <li key={index}>{value}</li>
                    ))}
                  </ul>
                  <p>
                    Danışmanlığı sürdür seçeneğiyle bu soruları
                    yanıtlayabilirsin.
                  </p>
                </>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    if (
                      !window.confirm(
                        "Bu fotoğraf izniyle oluşturulan tüm bağlı raporların erişimi kapanır. İzin geri çekilsin mi?",
                      )
                    )
                      return;
                    const consentId = selected.consentId;
                    setSelected(null);
                    setItems(null);
                    await privacyOperation(async () => {
                      await confirmWithdrawal(() =>
                        api.request(
                          "/mvp/v1/photos/consents/" +
                            encodeURIComponent(consentId) +
                            "/withdraw",
                          "POST",
                        ),
                      );
                      return "Fotoğraf izni geri çekildi. Bağlı erişim kapatıldı; fiziksel silme bekleniyor.";
                    });
                  })
                }
              >
                Fotoğraf iznini geri çek
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setSelected(null)}
              >
                Raporu kapat
              </button>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
