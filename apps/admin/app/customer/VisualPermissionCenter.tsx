"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeWindow,
  readVisualPermissionPage,
  scheduleVisualExpiry,
  VISUAL_AREAS,
  withdrawVisualPermission,
  type MvpApiClient,
  type VisualArea,
  type VisualPermission,
  type VisualPermissionPage,
} from "@beauty-platform/types";
export type VisualPrivacyOperation = (
  action: () => Promise<string>,
) => Promise<void>;
const labels: Record<VisualArea, string> = {
  HAIR: "Saç",
  SKIN: "Cilt",
  NAIL: "Tırnak",
};
export function VisualPermissionCenter({
  api,
  busy,
  run,
  privacyOperation,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  privacyOperation: VisualPrivacyOperation;
}) {
  const [area, setArea] = useState<VisualArea>("HAIR");
  const [page, setPage] = useState<VisualPermissionPage>();
  const epoch = useRef(0);
  const [message, setMessage] = useState("");
  function clear() {
    epoch.current++;
    setPage(undefined);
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
    if (!page?.items.length) return;
    const earliest = page.items.reduce((a, b) =>
      Date.parse(a.expiresAt) <= Date.parse(b.expiresAt) ? a : b,
    );
    return scheduleVisualExpiry(earliest.expiresAt, clear);
  }, [page]);
  async function load(nextArea: VisualArea, more = false) {
    const old = more ? page : undefined;
    if (more && (!old || !old.nextCursor || old.area !== nextArea)) return;
    const id = ++epoch.current;
    if (!more) setPage(undefined);
    setMessage("");
    try {
      const next = await readVisualPermissionPage(
        api,
        nextArea,
        old?.nextCursor ?? undefined,
      );
      if (id !== epoch.current || document.hidden) return;
      if (
        old &&
        next.items.some((item) => old.items.some((row) => row.id === item.id))
      )
        throw new Error("İzin listesi değişti.");
      setPage({
        ...next,
        items: [
          ...(old?.items ?? []).filter((row) => activeWindow(row.expiresAt)),
          ...next.items,
        ],
      });
    } catch (error) {
      if (id === epoch.current) {
        setPage(undefined);
        setMessage("İzin listesi doğrulanamadı. Listeyi yeniden açın.");
      }
      throw error;
    }
  }
  async function revoke(permission: VisualPermission) {
    if (
      !page?.items.some(
        (item) => item.id === permission.id && item.area === area,
      ) ||
      !window.confirm(
        permission.purpose === "DESIRED_LOOK"
          ? "Bu hedef fotoğraf izni ve bağlı karşılaştırma erişimi geri çekilsin mi?"
          : "Bu izinle oluşturulan bağlı fotoğraf ve AI raporlarının erişimi kapanır. İzni geri çekmek istiyor musun?",
      )
    )
      return;
    clear();
    await privacyOperation(async () => {
      await withdrawVisualPermission(api, permission);
      return "Fotoğraf izni geri çekildi. Bağlı erişim kapatıldı; fiziksel silme bekleniyor.";
    });
  }
  return (
    <section
      aria-label="Fotoğraf izinlerim"
      className="customer-visual-analysis"
    >
      <h3>Fotoğraf izinlerim</h3>
      <p>
        Görsel analiz ve hedef görünüm için verdiğin ayrı izinleri yönet. AI
        sağlayıcısı kapalı olsa bile izinlerini geri çekebilirsin.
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
              void run(() => load(value));
            }}
          >
            {labels[value]}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => load(area))}
        >
          {page ? "İzinleri yenile" : "İzinleri göster"}
        </button>
        {page && (
          <button type="button" className="customer-secondary" onClick={clear}>
            Kapat
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {page && !page.items.length && !page.nextCursor && (
        <p>Bu alanda geçerli fotoğraf izni bulunamadı.</p>
      )}
      {page?.items.map((item) => (
        <article className="passport-visit-card" key={item.id}>
          <strong>
            {item.purpose === "DESIRED_LOOK"
              ? "Hedef görünüm fotoğrafı"
              : item.reusable
                ? "Yeniden kullanılabilir analiz izni"
                : "Tek fotoğraf analiz izni"}
          </strong>
          <p>
            Verildi: {new Date(item.createdAt).toLocaleString("tr-TR")} · Son
            kullanım: {new Date(item.expiresAt).toLocaleString("tr-TR")}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => revoke(item))}
          >
            İzni geri çek
          </button>
        </article>
      ))}
      {page?.nextCursor && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void run(() => load(area, true))}
        >
          Daha eski izinleri göster
        </button>
      )}
    </section>
  );
}
