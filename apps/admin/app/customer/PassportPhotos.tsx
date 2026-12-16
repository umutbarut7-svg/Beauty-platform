"use client";
import { useEffect, useMemo, useState } from "react";
import {
  passportGallery,
  passportPhotoNotice,
  photoSlotLabels,
  type PassportGalleryState,
  type MvpApiClient,
} from "@beauty-platform/types";
export function PassportPhotos({
  api,
  resultId,
  onClose,
}: {
  api: MvpApiClient;
  resultId: string;
  onClose: () => void;
}) {
  const [state, set] = useState<PassportGalleryState>({
    busy: true,
    open: true,
    frames: [],
    choices: [],
  });
  const gallery = useMemo(
    () =>
      passportGallery(api, resultId, (next) => {
        if (next.open) set(next);
        else onClose();
      }),
    [api, resultId, onClose],
  );
  const { frames, choices, busy, message } = state;
  const free = (["BEFORE", "AFTER"] as const).filter(
    (side) => !frames.some((x) => x.side === side),
  );
  useEffect(() => {
    const hide = () => {
      if (document.hidden) gallery.close();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", gallery.close);
    if (document.hidden) gallery.close();
    else void gallery.load();
    return () => {
      window.removeEventListener("pagehide", gallery.close);
      document.removeEventListener("visibilitychange", hide);
      gallery.dispose();
    };
  }, [gallery]);
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <button
        type="button"
        className="customer-secondary"
        onClick={gallery.close}
      >
        Fotoğrafları gizle
      </button>
      <>
        {message && <p role="status">{message}</p>}
        {busy && <p role="status">Kontrol ediliyor…</p>}
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          {frames.map((f) => (
            <figure
              key={f.id}
              style={{
                margin: 0,
                flex: "1 1 44%",
                minWidth: 108,
                display: "grid",
                gap: 8,
              }}
            >
              <figcaption>
                {f.side ? photoSlotLabels[f.side] : "Önizleme"}
              </figcaption>
              <img
                src={f.uri}
                alt={f.side ? photoSlotLabels[f.side] : "Önizleme"}
                style={{
                  width: "100%",
                  height: "auto",
                  aspectRatio: "4/5",
                  objectFit: "contain",
                  borderRadius: 16,
                  maxHeight: 340,
                }}
              />
              <small>
                İzin sonu · {new Date(f.expiresAt).toLocaleString("tr-TR")}
              </small>
              {f.side ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void gallery.load({ photo: f, side: null })}
                >
                  Bağlantıyı kaldır
                </button>
              ) : (
                <>
                  <p>{passportPhotoNotice}</p>
                  {free.map((side) => (
                    <button
                      key={side}
                      type="button"
                      disabled={busy}
                      onClick={() => void gallery.load({ photo: f, side })}
                    >
                      {photoSlotLabels[side]} olarak bağla
                    </button>
                  ))}
                </>
              )}
            </figure>
          ))}
        </div>
        {free.length > 0 &&
          choices.map((x, i) => (
            <button
              type="button"
              key={x.id}
              disabled={busy}
              onClick={() => void gallery.choose(x.id)}
            >
              {i + 1}. fotoğrafı göster ·{" "}
              {new Date(x.createdAt).toLocaleString("tr-TR")}
            </button>
          ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void gallery.load()}
        >
          Yenile
        </button>
      </>
    </div>
  );
}
