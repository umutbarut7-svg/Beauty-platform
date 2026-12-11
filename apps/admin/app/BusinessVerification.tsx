"use client";

import { useState } from "react";
import {
  type MvpApiClient,
  type MvpVerificationPolicy,
  type MvpVerificationRequest,
} from "@beauty-platform/types";

const labels: Record<string, string> = {
  SUBMITTED: "İnceleme bekliyor",
  APPROVED: "Onaylandı",
  REJECTED: "Reddedildi",
  REVOKED: "Geri alındı",
  CANCELLED: "İptal edildi",
  EXPIRED: "Süresi doldu",
};

export function BusinessVerification({
  api,
  businessId,
  role,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  role: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [policy, setPolicy] = useState<MvpVerificationPolicy | null>(null);
  const [requests, setRequests] = useState<MvpVerificationRequest[] | null>(
    null,
  );
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState<{
    id: string;
    decision: "APPROVED" | "REJECTED" | "REVOKED";
    note: string;
  } | null>(null);
  const path = `/mvp/v1/businesses/${encodeURIComponent(businessId)}/verification`;
  const form = policy?.policy;
  const blocked = requests?.some((item) =>
    ["SUBMITTED", "APPROVED"].includes(item.status),
  );

  async function refresh() {
    const next = await api.request<MvpVerificationRequest[]>(path);
    setRequests(next);
  }
  async function refreshAfterWrite() {
    try {
      await refresh();
    } catch {
      setRequests(null);
      setNotice(
        "İşlem kaydedildi. Güncel durum için doğrulama kaydını yeniden yükleyin.",
      );
    }
  }

  return (
    <section aria-label="İşletme doğrulaması">
      <h3>İşletme doğrulaması</h3>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setPolicy(null);
            setRequests(null);
            setAnswers({});
            setReview(null);
            setNotice("");
            const current = await api.request<MvpVerificationPolicy>(
              "/mvp/v1/verification/policy",
            );
            if (current.automatic !== false)
              throw new Error("Invalid verification policy");
            await refresh();
            setPolicy(current);
          })
        }
      >
        Doğrulama durumunu yükle
      </button>
      {policy && !form && (
        <p>Yeni başvurular, doğrulama koşulları onaylanınca açılır.</p>
      )}
      {notice && <p role="status">{notice}</p>}
      {requests && requests.length === 0 && (
        <p>Henüz doğrulama başvurusu yok.</p>
      )}
      {form && requests && !blocked && role !== "SUPER_ADMIN" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void run(async () => {
              const submitted = Object.fromEntries(
                form.fields.map(({ key }) => [key, answers[key]?.trim() ?? ""]),
              );
              if (
                Object.values(submitted).some(
                  (answer) => !answer || answer.length > 1000,
                )
              ) {
                setNotice("Tüm doğrulama alanlarını doldurun.");
                return;
              }
              await api.request(path, "POST", {
                policyVersion: form.version,
                answers: submitted,
              });
              setAnswers({});
              setNotice("Başvuru incelemeye alındı.");
              await refreshAfterWrite();
            });
          }}
        >
          <p>{form.notice}</p>
          {form.fields.map(({ key, label }) => (
            <label key={key}>
              {label}
              <textarea
                required
                maxLength={1000}
                disabled={busy}
                value={answers[key] ?? ""}
                onChange={(event) =>
                  setAnswers({ ...answers, [key]: event.target.value })
                }
              />
            </label>
          ))}
          <button disabled={busy}>İncelemeye gönder</button>
        </form>
      )}
      {requests?.map((item) => {
        const itemPath = path + "/" + encodeURIComponent(item.id);
        return (
          <article key={item.id}>
            <p>{labels[item.status] ?? "Durum bilinmiyor"}</p>
            {item.reviewNote && <p>{item.reviewNote}</p>}
            {role !== "SUPER_ADMIN" && item.status === "SUBMITTED" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await api.request(itemPath + "/cancel", "POST");
                    setNotice("Başvuru iptal edildi.");
                    await refreshAfterWrite();
                  })
                }
              >
                Başvuruyu iptal et
              </button>
            )}
            {role === "SUPER_ADMIN" && form && (
              <>
                <dl>
                  {Object.entries(item.answers).map(([key, value]) => (
                    <div key={key}>
                      <dt>
                        {form.fields.find((field) => field.key === key)
                          ?.label ?? key}
                      </dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                {item.status === "SUBMITTED" &&
                  item.policyVersion === form.version &&
                  (["APPROVED", "REJECTED"] as const).map((decision) => (
                    <button
                      key={decision}
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setReview({ id: item.id, decision, note: "" })
                      }
                    >
                      {decision === "APPROVED"
                        ? "Onay kararını hazırla"
                        : "Ret kararını hazırla"}
                    </button>
                  ))}
                {item.status === "APPROVED" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setReview({ id: item.id, decision: "REVOKED", note: "" })
                    }
                  >
                    Geri alma kararını hazırla
                  </button>
                )}
              </>
            )}
            {review?.id === item.id && form && role === "SUPER_ADMIN" && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    const note = review.note.trim();
                    if (!note) return;
                    await api.request(itemPath + "/review", "POST", {
                      decision: review.decision,
                      note,
                    });
                    setReview(null);
                    setNotice("İnceleme kararı kaydedildi.");
                    await refreshAfterWrite();
                  });
                }}
              >
                <label>
                  Karar gerekçesi
                  <textarea
                    required
                    maxLength={1000}
                    disabled={busy}
                    value={review.note}
                    onChange={(event) =>
                      setReview({ ...review, note: event.target.value })
                    }
                  />
                </label>
                <button disabled={busy || !review.note.trim()}>
                  Kararı kaydet
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setReview(null)}
                >
                  Vazgeç
                </button>
              </form>
            )}
          </article>
        );
      })}
    </section>
  );
}
