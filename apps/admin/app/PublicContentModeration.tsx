"use client";

import { useState } from "react";
import type { MvpApiClient } from "@beauty-platform/types";

type Report = {
  id: string;
  target: "PORTFOLIO" | "RATINGS";
  business: {
    name: string;
    description: string | null;
    _count: { reviews: number };
  };
};

export function PublicContentModeration({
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
  const [confirmHide, setConfirmHide] = useState<string | null>(null);
  const tenant = `/businesses/${encodeURIComponent(businessId)}`;
  const base = `${tenant}/public-content-reports`;

  async function load() {
    setConfirmHide(null);
    setReports(await api.request<Report[]>(`${base}?limit=50`));
  }

  async function review(id: string, decision: "KEEP" | "HIDE") {
    await api.request(`${base}/${encodeURIComponent(id)}/review`, "POST", {
      decision,
    });
    await load();
  }

  return (
    <section aria-label="Kamusal içerik şikâyetleri">
      <h3>Kamusal içerik şikâyetleri</h3>
      <button type="button" disabled={busy} onClick={() => void run(load)}>
        Şikâyetleri yükle
      </button>
      {reports?.length === 0 && <p>Bekleyen şikâyet bulunamadı.</p>}
      {reports?.map((report) => (
        <article key={report.id}>
          <h4>{report.business.name}</h4>
          <p>
            {report.target === "PORTFOLIO" ? "İşletme profili" : "Puan özeti"}
          </p>
          {report.target === "PORTFOLIO" ? (
            <p>{report.business.description || "Profil açıklaması yok."}</p>
          ) : (
            <p>{report.business._count.reviews} değerlendirme kaydı</p>
          )}
          {confirmHide === report.id ? (
            <>
              <p>
                {report.target === "PORTFOLIO"
                  ? "İşletmenin kamusal görünürlüğü kapatılacak."
                  : "Puan özeti keşfetten kaldırılacak."}
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => review(report.id, "HIDE"))}
              >
                Gizlemeyi onayla
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmHide(null)}
              >
                Vazgeç
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmHide(report.id)}
              >
                İçeriği gizle
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void run(() => review(report.id, "KEEP"))}
              >
                Görünürlüğü koru ve şikâyeti kapat
              </button>
            </>
          )}
        </article>
      ))}
    </section>
  );
}
