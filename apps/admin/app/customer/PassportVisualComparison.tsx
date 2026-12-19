"use client";
import { useEffect, useRef, useState } from "react";
import {
  readVisualProgressFrames,
  VISUAL_AREAS,
  type MvpApiClient,
  type VisualArea,
} from "@beauty-platform/types";

const labels = { HAIR: "Saç", SKIN: "Cilt", NAIL: "Tırnak" } as const;
type Frames = NonNullable<Awaited<ReturnType<typeof readVisualProgressFrames>>>;

export function PassportVisualComparison({
  api,
  busy,
  run,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [area, setArea] = useState<VisualArea>("HAIR");
  const [view, setView] = useState<{ id: number; frames: Frames }>();
  const [loaded, setLoaded] = useState<number[]>([]);
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function close() {
    epoch.current++;
    clearTimeout(timer.current);
    setView(undefined);
    setLoaded([]);
    setMessage("");
  }
  useEffect(() => {
    const hide = () => {
      if (document.hidden) close();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", close);
    return () => {
      epoch.current++;
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", close);
    };
  }, []);
  async function compare() {
    close();
    const id = epoch.current;
    const current = () => id === epoch.current && !document.hidden;
    try {
      const next = await readVisualProgressFrames(api, area, current);
      if (!current()) return;
      if (!next) {
        setMessage(
          "Aynı alana ait iki farklı, doğrulanmış ve erişilebilir fotoğraf henüz yok.",
        );
        return;
      }
      setView({ id, frames: next });
      timer.current = setTimeout(
        () => {
          if (current()) close();
        },
        Math.max(
          0,
          Math.min(30000, ...next.map((frame) => frame.expiresAt - Date.now())),
        ),
      );
    } catch {
      if (current()) {
        close();
        setMessage(
          "İki fotoğrafın erişimi doğrulanamadı. Hiçbiri gösterilmedi.",
        );
      }
    }
  }
  return (
    <section aria-label="Görsel gelişimim">
      <h3>Görsel gelişimim</h3>
      <p>
        Son iki farklı uygun kaydı karşılaştır. Tarihler fotoğrafın kaydedildiği
        zamanı gösterir; sonuç ölçümü veya işlem etkisi değildir.
      </p>
      <div className="passport-visit-actions">
        {VISUAL_AREAS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={area === value}
            disabled={busy}
            onClick={() => {
              close();
              setArea(value);
            }}
          >
            {labels[value]}
          </button>
        ))}
        <button
          type="button"
          disabled={busy && !view}
          onClick={() => (view ? close() : void run(compare))}
        >
          {view ? "Fotoğrafları gizle" : "İki özel fotoğrafı aç"}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {view && (
        <>
          {loaded.length !== 2 && (
            <p role="status">İki fotoğraf hazırlanıyor…</p>
          )}
          <div
            className="passport-photo-pair"
            style={{ visibility: loaded.length === 2 ? "visible" : "hidden" }}
            aria-hidden={loaded.length !== 2}
          >
            {view.frames.map((frame, index) => (
              <figure
                key={view.id + ":" + index}
                className="passport-photo-slot"
              >
                <div className="passport-photo-frame">
                  <img
                    src={frame.uri}
                    alt={
                      index === 0
                        ? "Daha önce kaydedilen özel fotoğraf"
                        : "Daha sonra kaydedilen özel fotoğraf"
                    }
                    onLoad={() => {
                      if (view.id !== epoch.current || document.hidden) return;
                      if (
                        view.frames.some(
                          (value) => value.expiresAt <= Date.now(),
                        )
                      ) {
                        close();
                        return;
                      }
                      setLoaded((old) =>
                        old.includes(index) ? old : [...old, index],
                      );
                    }}
                    onError={() => {
                      if (view.id !== epoch.current) return;
                      close();
                      setMessage(
                        "Fotoğraflardan biri açılamadı. Hiçbiri gösterilmedi.",
                      );
                    }}
                  />
                </div>
                <figcaption>{index === 0 ? "Önce" : "Sonra"}</figcaption>
                <small>
                  {new Date(frame.storedAt).toLocaleString("tr-TR")}
                </small>
              </figure>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
