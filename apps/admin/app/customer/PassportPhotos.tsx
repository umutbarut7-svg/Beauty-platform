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
}: {
  api: MvpApiClient;
  resultId: string;
}) {
  const [state, set] = useState<PassportGalleryState>({
    busy: false,
    open: false,
    frames: [],
    choices: [],
  });
  const gallery = useMemo(
    () => passportGallery(api, resultId, set),
    [api, resultId],
  );
  const { frames, choices, busy, open, message } = state;
  const free = (["BEFORE", "AFTER"] as const).filter(
    (side) => !frames.some((x) => x.side === side),
  );
  useEffect(() => {
    const hide = () => {
      if (document.hidden) gallery.close();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", gallery.close);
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
        disabled={busy}
        aria-expanded={open}
        onClick={() => (open ? gallery.close() : void gallery.load())}
      >
        {open ? "Fotoğrafları gizle" : "Özel fotoğraflarım"}
      </button>
      {open && (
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
      )}
    </div>
  );
}
