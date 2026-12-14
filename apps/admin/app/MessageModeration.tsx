"use client";

import { useState } from "react";
import type { MvpApiClient } from "@beauty-platform/types";
import { PublicContentModeration } from "./PublicContentModeration";

const reasons = {
  HARASSMENT: "Taciz",
  SPAM: "İstenmeyen mesaj",
  INAPPROPRIATE: "Uygunsuz içerik",
  OTHER: "Diğer",
} as const;

type Report = {
  id: string;
  reason: keyof typeof reasons;
  message: { body: string; hiddenAt: string | null };
};

type Decision = "KEEP" | "HIDE";

export function MessageModeration({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [confirmation, setConfirmation] = useState<{
    id: string;
    decision: Decision;
  } | null>(null);
  const base = `/businesses/${encodeURIComponent(businessId)}/message-reports`;

  async function load() {
    setConfirmation(null);
    setReports(null);
    setReports(await api.request<Report[]>(`${base}?limit=50`));
  }

  async function review(id: string, decision: Decision) {
    const endpoint = `${base}/${encodeURIComponent(id)}/review`;
    await api.request(endpoint, "POST", { decision });
    setConfirmation(null);
    setReports((current) => {
      if (!current) return null;
      return current.filter((report) => report.id !== id);
    });
  }

  return (
    <section aria-label="Mesaj şikâyetleri">
      <PublicContentModeration
        api={api}
        businessId={businessId}
        busy={busy}
        run={run}
      />
      <h3>Mesaj şikâyetleri</h3>
      <button type="button" disabled={busy} onClick={() => void run(load)}>
        Bekleyen şikâyetleri yükle
      </button>
      {reports?.length === 0 && <p>Bekleyen şikâyet bulunamadı.</p>}
      {reports?.map((report) => (
        <article key={report.id}>
          <p>{reasons[report.reason]}</p>
          {report.message.hiddenAt && <p>Mesaj kullanıcılara gizli.</p>}
          <details>
            <summary>Bildirilen mesajı göster</summary>
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {report.message.body}
            </p>
          </details>
          {confirmation?.id === report.id ? (
            <>
              <p role="status">
                {confirmation.decision === "HIDE"
                  ? "Mesajı katılımcılardan gizle ve şikâyeti kapat."
                  : "Mesajın görünürlüğünü koru ve şikâyeti kapat."}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  void run(() => review(report.id, confirmation.decision));
                }}
              >
                Kararı kaydet
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                Vazgeç
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setConfirmation({ id: report.id, decision: "HIDE" })
                }
              >
                Mesajı gizle
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  setConfirmation({ id: report.id, decision: "KEEP" })
                }
              >
                Şikâyeti kapat
              </button>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
