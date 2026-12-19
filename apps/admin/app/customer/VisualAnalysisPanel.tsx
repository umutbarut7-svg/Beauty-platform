"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeWindow,
  areaReadinessMessage,
  canAnalyze,
  confirmWithdrawal,
  createVisualSelfSession,
  prepareWebPhoto,
  PhotoPreparationError,
  readSelfSession,
  readVisualSelfSetup,
  scheduleVisualExpiry,
  submitVisualSelfAttempt,
  visibleVisualReport,
  VisualAdmission,
  type MvpApiClient,
  type MvpVisualSession,
  type MvpVisualSessionSummary,
  type VisualArea,
  type VisualSelfSetup,
} from "@beauty-platform/types";
import type { CareSuggestion } from "./PrivateCarePanel";
import type { VisualPrivacyOperation } from "./VisualPermissionCenter";
import { VisualReportText } from "./VisualReportText";
import { VisualExpertOptions } from "./VisualExpertOptions";
import { DesiredLookHistory } from "./DesiredLookHistory";
import { liveReportActions } from "./visual-live-report";
import type { CustomerBookingOffer } from "./CustomerBooking";

const instructions: Record<VisualArea, string> = {
  HAIR: "Saç diplerinden uçlara kadar, gün ışığında ve filtresiz. Yüzünün görünmesi gerekmiyor.",
  SKIN: "Yalnız değerlendirmek istediğin cilt alanını, eşit ışıkta ve filtresiz kadraja al.",
  NAIL: "Tırnaklarını ve yakın çevresini, eşit gün ışığında ve filtresiz kadraja al.",
};
export function VisualAnalysisPanel({
  api,
  area,
  busy,
  run,
  privacyOperation,
  onCareSuggestion,
  bookingSetting,
  onOffer,
  historyItems,
  resume,
  onHistory,
  onClose,
}: {
  api: MvpApiClient;
  area: VisualArea;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  privacyOperation: VisualPrivacyOperation;
  onCareSuggestion: (value: CareSuggestion) => void;
  bookingSetting?: string;
  onOffer: (offer: CustomerBookingOffer) => void;
  historyItems: MvpVisualSessionSummary[] | null;
  resume?: MvpVisualSessionSummary;
  onHistory: () => Promise<void>;
  onClose: () => void;
}) {
  const [open, setOpen] = useState(!!resume);
  const [setup, setSetup] = useState<VisualSelfSetup | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [intent, setIntent] = useState("");
  const [target, setTarget] = useState("");
  const [session, setSession] = useState<MvpVisualSession>();
  const [answers, setAnswers] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [reviewRequired, setReviewRequired] = useState(false);
  const [attemptUncertain, setAttemptUncertain] = useState(false);
  const epoch = useRef(0);
  const admission = useRef(new VisualAdmission());
  function clear() {
    epoch.current++;
    setOpen(false);
    setSetup(null);
    setAccepted(false);
    setPhoto(undefined);
    setIntent("");
    setTarget("");
    setSession(undefined);
    setAnswers([]);
    setMessage("");
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", clear);
    return () => {
      epoch.current++;
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    return scheduleVisualExpiry(session.expiresAt, () => {
      clear();
      setMessage("Danışmanlık izni sona erdi.");
    });
  }, [session]);
  useEffect(() => {
    if (!setup?.grant) return;
    return scheduleVisualExpiry(setup.grant.expiresAt, () => {
      epoch.current++;
      setSetup(null);
      setPhoto(undefined);
      setAccepted(false);
      setMessage(
        "Fotoğraf izni sona erdi. İzin durumunu yeniden kontrol edin.",
      );
    });
  }, [setup?.grant]);
  const current = (id: number) => epoch.current === id && !document.hidden;
  const grantActive = !!setup?.grant && activeWindow(setup.grant.expiresAt);
  const policy = setup?.capability.policy;
  async function readSetup() {
    const id = ++epoch.current;
    setOpen(true);
    setSetup(null);
    setAccepted(false);
    setPhoto(undefined);
    setMessage("");
    // Always reconcile existing sessions before a new upload, including after
    // an interrupted or uncertain prior create. This is a read, not a retry.
    await onHistory();
    if (!current(id)) return;
    const next = await readVisualSelfSetup(api, area, () => current(id));
    if (!current(id)) return;
    setSetup(next);
    setReviewRequired(false);
  }
  async function prepare(file: File) {
    const id = ++epoch.current;
    setPhoto(undefined);
    setMessage("");
    try {
      const jpeg = await prepareWebPhoto(
        { uri: "", file },
        { requireConsultationFrame: true },
      );
      if (current(id)) setPhoto(jpeg);
    } catch (error) {
      if (current(id))
        setMessage(
          error instanceof PhotoPreparationError
            ? error.message
            : "Fotoğraf hazırlanamadı. Başka bir fotoğraf seçin.",
        );
    }
  }
  function showSession(next: MvpVisualSession) {
    setSession(next);
    setAnswers(
      next.status === "NEEDS_INFORMATION"
        ? (next.output?.questions.map(() => "") ?? [])
        : [],
    );
  }
  async function create() {
    if (
      !setup ||
      !policy ||
      !photo ||
      reviewRequired ||
      (!accepted && !grantActive)
    )
      return;
    const id = ++epoch.current;
    setReviewRequired(true);
    setMessage("");
    setPhoto(undefined);
    setAccepted(false);
    const result = await createVisualSelfSession(
      api,
      {
        area,
        policy,
        grant: grantActive ? setup.grant : null,
        accepted,
        photo,
        intent,
        target,
      },
      () => current(id),
    );
    if (!current(id)) return;
    setSetup(null);
    if (result.state === "CREATED") {
      setReviewRequired(false);
      setAttemptUncertain(false);
      setIntent("");
      setTarget("");
      showSession(result.session);
      setMessage("Fotoğraf kaydedildi. Analizi ayrı olarak başlatabilirsin.");
      await onHistory();
    } else setMessage(result.message);
  }
  async function revoke() {
    if (
      !setup?.grant ||
      !window.confirm(
        "Bu geçerli izinle oluşturulan bağlı fotoğraf ve raporların erişimi kapanır. Fotoğraf iznini geri çekmek istiyor musun?",
      )
    )
      return;
    const grant = setup.grant;
    clear();
    await privacyOperation(async () => {
      await confirmWithdrawal(() =>
        api.request(
          "/mvp/v1/photos/consents/" +
            encodeURIComponent(grant.id) +
            "/withdraw",
          "POST",
        ),
      );
      return "Fotoğraf izni geri çekildi. Bağlı erişim kapatıldı; fiziksel silme bekleniyor.";
    });
  }
  async function refresh() {
    const scope = session ?? resume;
    if (!scope) return;
    const id = ++epoch.current;
    setAnswers([]);
    setAttemptUncertain(true);
    setMessage("");
    const next = await readSelfSession(
      api,
      area,
      scope,
      () => current(id),
      session,
    );
    if (current(id) && next) {
      showSession(next);
      setAttemptUncertain(false);
      await onHistory();
    }
  }
  async function analyze() {
    if (!session || attemptUncertain) return;
    const id = ++epoch.current;
    setAttemptUncertain(true);
    setMessage("");
    const result = await submitVisualSelfAttempt(
      api,
      admission.current,
      area,
      session,
      answers,
      () => current(id),
    );
    if (!current(id)) return;
    if (result.state === "UPDATED") {
      showSession(result.session);
      setAttemptUncertain(false);
      await onHistory();
    } else setMessage(result.message);
  }
  const output =
    session && !attemptUncertain
      ? visibleVisualReport(session, Date.now(), area)
      : null;
  const actions = liveReportActions(
    session,
    area,
    attemptUncertain,
    historyItems,
  );
  return (
    <section
      className="customer-visual-analysis"
      aria-label="Görsel danışmanlık"
    >
      {!open ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => (resume ? setOpen(true) : void run(readSetup))}
        >
          {resume ? "Danışmanlığı aç" : "Yeni görsel danışmanlık"}
        </button>
      ) : (
        <>
          <div className="passport-visit-actions">
            <button
              type="button"
              className="customer-secondary"
              onClick={() => {
                clear();
                onClose();
              }}
            >
              Danışmanlığı kapat
            </button>
            {!session && !resume && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(readSetup)}
              >
                {reviewRequired
                  ? "Kayıtları ve izinleri kontrol et"
                  : "İzin durumunu yenile"}
              </button>
            )}
          </div>
          {message && <p role="status">{message}</p>}
          {!session && resume && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(refresh)}
            >
              Danışmanlık durumunu doğrula
            </button>
          )}
          {!session && !resume && setup && (
            <>
              <p role="status">{areaReadinessMessage(setup.capability)}</p>
              {policy && setup.capability.available && !reviewRequired && (
                <>
                  <label>
                    Bakım isteğin
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={intent}
                      disabled={busy}
                      onChange={(event) => setIntent(event.target.value)}
                      placeholder="Ne hakkında danışmak istiyorsun?"
                    />
                  </label>
                  <label>
                    Hedefin
                    <textarea
                      rows={2}
                      maxLength={1000}
                      value={target}
                      disabled={busy}
                      onChange={(event) => setTarget(event.target.value)}
                      placeholder="Beklediğin görünüm veya bakım"
                    />
                  </label>
                  <p>
                    {instructions[area]} Dosya cihazında hazırlanır; yalnız
                    onayladığın fotoğraf gönderilir.
                  </p>
                  <label>
                    Fotoğraf seç
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/heic,image/heif,.heic,.heif"
                      disabled={busy}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        event.currentTarget.value = "";
                        if (file) void run(() => prepare(file));
                      }}
                    />
                  </label>
                  {photo && (
                    <p role="status">Fotoğraf yerel olarak hazırlandı.</p>
                  )}
                  <details open={!grantActive}>
                    <summary>Fotoğraf izin koşulları</summary>
                    <p className="customer-visual-notice">{policy.notice}</p>
                    <p>Saklama süresi: {policy.retentionHours} saat.</p>
                  </details>
                  {grantActive ? (
                    <>
                      <p>
                        Mevcut alan ve amaç iznin geçerli. Yeniden izin
                        istenmez.
                      </p>
                      <button
                        className="customer-secondary"
                        type="button"
                        disabled={busy}
                        onClick={() => void run(revoke)}
                      >
                        Fotoğraf iznini geri çek
                      </button>
                    </>
                  ) : (
                    <label className="customer-visual-consent">
                      <input
                        type="checkbox"
                        checked={accepted}
                        disabled={busy}
                        onChange={(event) => setAccepted(event.target.checked)}
                      />{" "}
                      Fotoğraf izin koşullarını kabul ediyorum.
                    </label>
                  )}
                  <button
                    type="button"
                    disabled={
                      busy ||
                      !photo ||
                      !intent.trim() ||
                      !target.trim() ||
                      (!grantActive && !accepted)
                    }
                    onClick={() => void run(create)}
                  >
                    Fotoğrafı kaydet
                  </button>
                </>
              )}
            </>
          )}
          {session && (
            <>
              <p>
                Geçerlilik:{" "}
                {new Date(session.expiresAt).toLocaleString("tr-TR")}
              </p>
              {session.status === "CREATED" && (
                <p>Fotoğraf hazır. Yeni analiz açık onayınla başlatılır.</p>
              )}
              {session.status === "RUNNING" && (
                <p>
                  Analiz işleniyor. Yeni istek başlatmadan durumu kontrol et.
                </p>
              )}
              {session.status === "FAILED" && <p>Analiz tamamlanamadı.</p>}
              {output && (
                <VisualReportText
                  report={output}
                  area={area}
                  status={output.status}
                  onPlanStep={
                    !busy && session.status === "PLAN"
                      ? (step) =>
                          onCareSuggestion({
                            area,
                            step,
                            expiresAt: session.expiresAt,
                            sessionId: session.id,
                            attempts: session.attempts,
                          })
                      : undefined
                  }
                />
              )}
              {actions && (
                <>
                  <VisualExpertOptions
                    key={
                      actions.session.id + ":live:" + actions.session.attempts
                    }
                    api={api}
                    session={actions.session}
                    busy={busy}
                    run={run}
                    bookingSetting={bookingSetting}
                    onOffer={onOffer}
                  />
                  {actions.sourceConsentId ? (
                    <DesiredLookHistory
                      key={
                        actions.session.id +
                        ":" +
                        actions.session.attempts +
                        ":" +
                        actions.sourceConsentId
                      }
                      api={api}
                      session={actions.session}
                      sourceConsentId={actions.sourceConsentId}
                      privacyOperation={privacyOperation}
                      busy={busy}
                      run={run}
                      bookingSetting={bookingSetting}
                      onOffer={onOffer}
                    />
                  ) : (
                    <button
                      type="button"
                      className="customer-secondary"
                      disabled={busy}
                      onClick={() => void run(onHistory)}
                    >
                      Hedef görünüm için rapor bağlantısını doğrula
                    </button>
                  )}
                </>
              )}
              {session.status === "NEEDS_INFORMATION" &&
                output?.questions.map((question, index) => (
                  <label key={index}>
                    {question}
                    <textarea
                      rows={2}
                      maxLength={500}
                      value={answers[index] ?? ""}
                      disabled={busy || attemptUncertain}
                      onChange={(event) =>
                        setAnswers((old) =>
                          old.map((value, i) =>
                            i === index ? event.target.value : value,
                          ),
                        )
                      }
                    />
                  </label>
                ))}
              <div className="passport-visit-actions">
                {canAnalyze(session, area, answers) && (
                  <button
                    type="button"
                    disabled={busy || attemptUncertain}
                    onClick={() => void run(analyze)}
                  >
                    {session.status === "NEEDS_INFORMATION"
                      ? "Yanıtları gönder ve değerlendir"
                      : "Görsel analizi başlat"}
                  </button>
                )}
                {session.status !== "PLAN" && (
                  <button
                    className="customer-secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void run(refresh)}
                  >
                    Analiz durumunu yenile
                  </button>
                )}
                {session.status === "PLAN" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        clear();
                        onClose();
                        await onHistory();
                      })
                    }
                  >
                    Beauty Passport kayıtlarına dön
                  </button>
                )}
              </div>
              {attemptUncertain && (
                <p role="status">
                  Yeni analiz başlatmadan önce kayıt durumunu yenile.
                </p>
              )}
            </>
          )}
          <p>
            Görsel AI ön değerlendirmesi tıbbi tanı, tedavi kararı veya sonuç
            garantisi değildir.
          </p>
        </>
      )}
    </section>
  );
}
