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
  const candidate = frames.find((frame) => frame.side === null);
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
        <div className="passport-photo-pair">
          {(["BEFORE", "AFTER"] as const).map((side) => {
            const frame = frames.find((item) => item.side === side);
            return (
              <figure key={side} className="passport-photo-slot">
                <div className="passport-photo-frame">
                  {frame ? (
                    <img src={frame.uri} alt={photoSlotLabels[side]} />
                  ) : (
                    <span>
                      {busy
                        ? "Kontrol ediliyor"
                        : message
                          ? "Görsel yok"
                          : "Bağlı değil"}
                    </span>
                  )}
                </div>
                <figcaption>{photoSlotLabels[side]}</figcaption>
                {frame && (
                  <>
                    <small>
                      İzin sonu ·{" "}
                      {new Date(frame.expiresAt).toLocaleString("tr-TR")}
                    </small>
                    <button
                      type="button"
                      className="customer-secondary"
                      disabled={busy}
                      onClick={() =>
                        void gallery.load({ photo: frame, side: null })
                      }
                    >
                      {photoSlotLabels[side]} bağlantısını kaldır
                    </button>
                  </>
                )}
              </figure>
            );
          })}
        </div>
        {candidate && (
          <div className="passport-photo-candidate">
            <strong>Seçilen fotoğraf · Önizleme</strong>
            <img src={candidate.uri} alt="Seçilen fotoğraf önizlemesi" />
            <small>
              İzin sonu ·{" "}
              {new Date(candidate.expiresAt).toLocaleString("tr-TR")}
            </small>
            <p>{passportPhotoNotice}</p>
            {free.map((side) => (
              <button
                key={side}
                type="button"
                disabled={busy}
                onClick={() => void gallery.load({ photo: candidate, side })}
              >
                {photoSlotLabels[side]} olarak bağla
              </button>
            ))}
          </div>
        )}
        {free.length > 0 && choices.length > 0 && (
          <strong>İzinli fotoğraflarından seç</strong>
        )}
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
