"use client";
import { useEffect, useRef, useState } from "react";
import type { VisualPrivacyOperation } from "./VisualPermissionCenter";
import { VisualReportText } from "./VisualReportText";
import {
  EXPERT_REVIEW_KINDS,
  EXPERT_REVIEW_NOTICE,
  expertReviewClient,
  hasCurrentExpertShare,
  expertReviewLabels,
  type ExpertReviewKind,
  type ExpertReviewShare,
  type ExpertShareOptions,
  type MvpApiClient,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  mode: "owner" | "expert" | "passport";
  businessId?: string;
  appointmentId?: string;
  allowShare?: boolean;
  privacyOperation?: VisualPrivacyOperation;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const areaLabels = { HAIR: "Saç", SKIN: "Cilt", NAIL: "Tırnak" };
const date = (value: string) => new Date(value).toLocaleDateString("tr-TR");

export function ExpertReviewPanel({
  api,
  mode,
  businessId,
  appointmentId,
  allowShare,
  busy,
  run,
  privacyOperation,
}: Props) {
  const client = expertReviewClient(api);
  const [rows, setRows] = useState<ExpertReviewShare[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [options, setOptions] = useState<ExpertShareOptions | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  const [kind, setKind] = useState<ExpertReviewKind>("REVIEWED");
  const [note, setNote] = useState("");
  const key = useRef<string | null>(null);
  const generation = useRef(0);
  useEffect(() => {
    const clear = () => {
      generation.current++;
      setRows(null);
      setCursor(null);
      setOptions(null);
      setSelected(null);
      setAccepted(false);
      setDraft(null);
      setNote("");
      key.current = null;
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
    const deadlines = [
      ...(rows ?? []).map((item) => item.expiresAt),
      ...(options?.reports ?? []).map((item) => item.expiresAt),
    ]
      .map(Date.parse)
      .filter(Number.isFinite);
    if (!deadlines.length) return;
    const timer = setTimeout(
      () => {
        generation.current++;
        setRows(null);
        setCursor(null);
        setOptions(null);
        setSelected(null);
        setAccepted(false);
        setDraft(null);
        setNote("");
        key.current = null;
      },
      Math.max(0, Math.min(2_147_483_647, Math.min(...deadlines) - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [rows, options]);
  const expert = mode === "expert";
  const report = options?.reports.find((item) => item.analysisId === selected);
  const action = (label: string, fn: () => void, disabled = false) => (
    <button type="button" disabled={busy || disabled} onClick={fn}>
      {label}
    </button>
  );
  async function refresh(after?: string) {
    const epoch = generation.current;
    if (!after) setRows(null);
    const page =
      expert && businessId && appointmentId
        ? await client.assigned(businessId, appointmentId)
        : await client.mine(businessId, appointmentId, after);
    if (epoch !== generation.current || document.visibilityState !== "visible")
      return;
    setRows((prev) =>
      after
        ? [
            ...(prev ?? []),
            ...page.items.filter(
              (item) => !prev?.some((p) => p.id === item.id),
            ),
          ]
        : page.items,
    );
    setCursor(page.nextCursor);
  }
  const clearDraft = () => {
    setDraft(null);
    setNote("");
    key.current = null;
  };
  const clearShare = () => {
    setOptions(null);
    setSelected(null);
    setAccepted(false);
    key.current = null;
  };
  const already = hasCurrentExpertShare(options, report, rows);
  const canShare =
    mode === "owner" && allowShare && !!businessId && !!appointmentId;
  async function openShare() {
    if (!canShare || !businessId || !appointmentId) return;
    clearShare();
    const epoch = generation.current;
    if (rows === null) await refresh();
    if (epoch !== generation.current || document.visibilityState !== "visible")
      return;
    const next = await client.options(businessId, appointmentId);
    if (epoch === generation.current && document.visibilityState === "visible")
      setOptions(next);
  }
  return (
    <section aria-label="Uzman değerlendirmeleri">
      <h3>Uzman değerlendirmeleri</h3>
      {rows === null ? (
        <>
          {action("Değerlendirmeleri göster", () => void run(() => refresh()))}
          {canShare && action("Rapor paylaş", () => void run(openShare))}
        </>
      ) : (
        <>
          {action("Güncelle", () => {
            clearDraft();
            clearShare();
            void run(() => refresh());
          })}
          {action("Kapat", () => {
            setRows(null);
            setCursor(null);
            clearDraft();
            clearShare();
          })}
          {rows.length === 0 && <p>Henüz paylaşılmış rapor yok.</p>}
          {rows.map((item) => (
            <article key={item.id} className="passport-visit-card">
              <h4>
                {areaLabels[item.area]} · {item.serviceName}
              </h4>
              <p>
                {item.recipientName} · {date(item.acceptedAt)}
              </p>
              <p>
                {item.revokedAt
                  ? "Paylaşım geri çekildi"
                  : item.sharingActive
                    ? "Geçerlilik: " + date(item.expiresAt)
                    : "Paylaşım geçerli değil"}
              </p>
              {item.report && (
                <>
                  <h4>AI raporu (orijinal)</h4>
                  <VisualReportText report={item.report} area={item.area} />
                  <h4>Uzmanın ayrı notları</h4>
                  {item.reviews.map((review) => (
                    <div key={review.id}>
                      <p>
                        <strong>
                          {expertReviewLabels[review.kind]} ·{" "}
                          {date(review.createdAt)}
                        </strong>
                      </p>
                      <p>{review.note}</p>
                    </div>
                  ))}
                  {!item.reviews.length && <p>Henüz uzman notu yok.</p>}
                </>
              )}
              {expert &&
                item.report &&
                !item.revokedAt &&
                item.reviews.length < 30 &&
                (draft === item.id ? (
                  <>
                    <label>
                      Değerlendirme türü{" "}
                      <select
                        value={kind}
                        disabled={busy}
                        onChange={(event) => {
                          setKind(event.target.value as ExpertReviewKind);
                          key.current = null;
                        }}
                      >
                        {EXPERT_REVIEW_KINDS.map((value) => (
                          <option key={value} value={value}>
                            {expertReviewLabels[value]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Uzman notu{" "}
                      <textarea
                        maxLength={1000}
                        disabled={busy}
                        value={note}
                        onChange={(event) => {
                          setNote(event.target.value);
                          key.current = null;
                        }}
                      />
                    </label>
                    {action(
                      "Değerlendirmeyi kaydet",
                      () =>
                        void run(async () => {
                          if (!businessId || !appointmentId) return;
                          key.current ??= crypto.randomUUID();
                          await client.append(
                            businessId,
                            appointmentId,
                            item.id,
                            { kind, note, requestId: key.current },
                          );
                          clearDraft();
                          await refresh();
                        }),
                      !note.trim(),
                    )}
                    {action("Vazgeç", clearDraft)}
                  </>
                ) : (
                  action("Uzman notu ekle", () => {
                    clearShare();
                    clearDraft();
                    setDraft(item.id);
                    setKind("REVIEWED");
                  })
                ))}
              {!expert &&
                !item.revokedAt &&
                action(
                  "Paylaşım iznini kaldır",
                  () =>
                    void run(async () => {
                      if (
                        !window.confirm("Uzmanın rapora erişimi kapatılsın mı?")
                      )
                        return;
                      generation.current++;
                      clearShare();
                      clearDraft();
                      setRows(null);
                      setCursor(null);
                      const revoke = async () => {
                        const receipt = await client.revoke(item.id);
                        if (receipt?.revoked !== true)
                          throw new Error(
                            "Paylaşım izni sonucu doğrulanamadı.",
                          );
                        return "Uzman paylaşım izni geri çekildi.";
                      };
                      if (privacyOperation) await privacyOperation(revoke);
                      else {
                        await revoke();
                        await refresh();
                      }
                    }),
                )}
            </article>
          ))}
          {cursor &&
            action(
              "Daha eski değerlendirmeler",
              () => void run(() => refresh(cursor)),
            )}
          {mode === "owner" && allowShare && businessId && appointmentId && (
            <>
              {action("Rapor paylaş", () => void run(openShare))}
              {options && (
                <>
                  <h4>
                    {options.recipientName} · {options.serviceName}
                  </h4>
                  {!options.reports.length && (
                    <p>Bu randevuya uygun, geçerli bir rapor bulunamadı.</p>
                  )}
                  <fieldset disabled={busy}>
                    <legend>Paylaşılacak rapor</legend>
                    {options.reports.map((item) => (
                      <label key={item.analysisId}>
                        <input
                          type="radio"
                          checked={selected === item.analysisId}
                          onChange={() => {
                            setSelected(item.analysisId);
                            setAccepted(false);
                            key.current = null;
                          }}
                        />
                        {areaLabels[item.area]} · {date(item.createdAt)}
                        {hasCurrentExpertShare(options, item, rows)
                          ? " · Paylaşıldı"
                          : ""}
                      </label>
                    ))}
                  </fieldset>
                  {report &&
                    (already ? (
                      <p>Bu rapor zaten bu uzmanla paylaşılmış.</p>
                    ) : (
                      <>
                        <h4>Paylaşılacak raporun tamamı</h4>
                        <VisualReportText
                          report={report.report}
                          area={report.area}
                        />
                        <p>{EXPERT_REVIEW_NOTICE}</p>
                        <label>
                          <input
                            type="checkbox"
                            checked={accepted}
                            disabled={busy}
                            onChange={(event) =>
                              setAccepted(event.target.checked)
                            }
                          />{" "}
                          Paylaşımı kabul ediyorum
                        </label>
                        {action(
                          "Bu raporu paylaş",
                          () =>
                            void run(async () => {
                              key.current ??= crypto.randomUUID();
                              await client.share(businessId, appointmentId, {
                                analysisId: report.analysisId,
                                area: report.area,
                                requestId: key.current,
                                expectedRecipientId: options.recipientId,
                                sourceFingerprint: report.sourceFingerprint,
                              });
                              clearShare();
                              await refresh();
                            }),
                          !accepted,
                        )}
                      </>
                    ))}
                  {action("Vazgeç", clearShare)}
                </>
              )}
            </>
          )}
          <p>Uzman notları tıbbi uygunluk veya sonuç garantisi değildir.</p>
        </>
      )}
    </section>
  );
}
