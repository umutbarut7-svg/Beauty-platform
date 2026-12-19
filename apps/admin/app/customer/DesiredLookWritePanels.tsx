"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  activeWindow,
  createTargetDraft,
  prepareWebPhoto,
  PhotoPreparationError,
  readTargetComparisonSetup,
  readTargetCreationSetup,
  readTargetPhotoPair,
  scheduleVisualExpiry,
  startTargetComparison,
  type ExistingDesiredLook,
  type MvpApiClient,
  type MvpVisualSession,
  type PhotoCapability,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  session: MvpVisualSession;
  sourceConsentId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onRefresh: () => Promise<void>;
};
type Policy = NonNullable<PhotoCapability["policy"]>;

function usePrivateEpoch(clear: () => void, expiresAt: string) {
  const epoch = useRef(0);
  // All sensitive fields are local, and every async result must belong to
  // this mounted, visible, still-valid session.
  const invalidate = useCallback(() => {
    epoch.current++;
    clear();
  }, [clear]);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) invalidate();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", invalidate);
    const stop = scheduleVisualExpiry(expiresAt, invalidate);
    return () => {
      epoch.current++;
      stop();
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", invalidate);
    };
  }, [expiresAt, invalidate]);
  return {
    begin: () => ++epoch.current,
    invalidate,
    current: (token: number) =>
      token === epoch.current && !document.hidden && activeWindow(expiresAt),
  };
}

export function DesiredLookCreate({
  api,
  session,
  sourceConsentId,
  busy,
  run,
  onRefresh,
}: Props) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [rights, setRights] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [photo, setPhoto] = useState<Blob>();
  const [preview, setPreview] = useState<string>();
  const [message, setMessage] = useState("");
  const [preparing, setPreparing] = useState(false);
  const clear = useCallback(() => {
    setPolicy(null);
    setRights(false);
    setAccepted(false);
    setPhoto(undefined);
    setPreview(undefined);
    setPreparing(false);
    setMessage("");
  }, []);
  const scope = usePrivateEpoch(clear, session.expiresAt);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    const timer = setTimeout(scope.invalidate, 120000);
    return () => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
    };
  }, [photo, scope.invalidate]);
  const source = { session, consentId: sourceConsentId };
  async function setup() {
    scope.invalidate();
    const token = scope.begin();
    try {
      const result = await readTargetCreationSetup(api, source, () =>
        scope.current(token),
      );
      if (!scope.current(token)) return;
      if (result.draft) {
        setMessage(
          "Bu danışmanlığa bağlı hedef zaten var. Mevcut hedefi açın.",
        );
        await onRefresh();
      } else if (!result.policy) {
        setMessage(
          "Hedef fotoğrafı için güvenli izin koşulları henüz hazır değil.",
        );
      } else setPolicy(result.policy);
    } catch {
      if (scope.current(token))
        setMessage("Hedef durumu doğrulanamadı. Fotoğraf gönderilmedi.");
    }
  }
  async function prepare(file: File) {
    const token = scope.begin();
    setPhoto(undefined);
    setPreview(undefined);
    setAccepted(false);
    setPreparing(true);
    setMessage("");
    try {
      const jpeg = await prepareWebPhoto(
        { uri: "", file },
        { requireConsultationFrame: true },
      );
      if (scope.current(token)) setPhoto(jpeg);
    } catch (cause) {
      if (scope.current(token))
        setMessage(
          cause instanceof PhotoPreparationError
            ? cause.message
            : "Hedef fotoğraf hazırlanamadı.",
        );
    } finally {
      if (scope.current(token)) setPreparing(false);
    }
  }
  async function upload() {
    if (!policy || !photo || !rights || !accepted || preparing) return;
    const token = scope.begin();
    try {
      const result = await createTargetDraft(
        api,
        source,
        {
          policy,
          photo,
          rightsConfirmed: rights,
          accepted,
        },
        () => scope.current(token),
      );
      if (!scope.current(token)) return;
      scope.invalidate();
      if (result.draft) {
        setMessage("Hedef fotoğrafı ayrı izinle bu danışmanlığa bağlandı.");
        await onRefresh();
      } else
        setMessage(
          result.cleanupUnconfirmed
            ? "Hedef kaydı veya iznin geri çekilmesi doğrulanamadı. Fotoğraf izinlerim ve hedef durumunu kontrol edin."
            : "Hedef kaydı doğrulanamadı. Yeni işlem öncesi hedef durumunu ve izinleri kontrol edin.",
        );
    } catch {
      if (scope.current(token)) {
        scope.invalidate();
        setMessage(
          "Hedef işlemi doğrulanamadı. Yeni işlem göndermeden hedef durumunu ve fotoğraf izinlerini kontrol edin.",
        );
      }
    }
  }
  return (
    <section aria-label="Yeni hedef görünüm fotoğrafı">
      {!policy ? (
        <button type="button" disabled={busy} onClick={() => void run(setup)}>
          Hedef fotoğraf ekle
        </button>
      ) : (
        <>
          <p>
            Hedef görünüm için kullanım hakkına sahip olduğun ayrı fotoğrafı
            seç; kendi analiz fotoğrafın değişmez.
          </p>
          <label>
            <input
              type="checkbox"
              checked={rights}
              disabled={busy || preparing}
              onChange={(event) => {
                setRights(event.target.checked);
                setAccepted(false);
                setPhoto(undefined);
                setPreview(undefined);
              }}
            />
            Fotoğrafı kullanma ve yükleme hakkım var.
          </label>
          {rights && (
            <>
              <label>
                Hedef fotoğraf
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy || preparing}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) void prepare(file);
                  }}
                />
              </label>
              {preparing && <p role="status">Fotoğraf cihazda hazırlanıyor…</p>}
              {preview && (
                <img
                  src={preview}
                  alt="Yalnız bu cihazdaki hedef görünüm önizlemesi"
                  style={{
                    maxWidth: "100%",
                    maxHeight: 240,
                    objectFit: "contain",
                  }}
                />
              )}
              {photo && (
                <>
                  <p>{policy.notice}</p>
                  <label>
                    <input
                      type="checkbox"
                      checked={accepted}
                      disabled={busy}
                      onChange={(event) => setAccepted(event.target.checked)}
                    />
                    Bu hedef fotoğraf iznini kabul ediyorum.
                  </label>
                  <button
                    type="button"
                    disabled={busy || !accepted}
                    onClick={() => void run(upload)}
                  >
                    Hedef fotoğrafı onayla ve bağla
                  </button>
                </>
              )}
            </>
          )}
          <button type="button" disabled={busy} onClick={scope.invalidate}>
            Vazgeç
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

export function DesiredLookComparisonStart({
  api,
  session,
  sourceConsentId,
  draft,
  busy,
  run,
  onRefresh,
}: Props & { draft: ExistingDesiredLook["draft"] }) {
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [message, setMessage] = useState("");
  const clear = useCallback(() => {
    setPolicy(null);
    setAccepted(false);
    setMessage("");
  }, []);
  const scope = usePrivateEpoch(clear, draft.expiresAt);
  const source = { session, consentId: sourceConsentId };
  async function setup() {
    scope.invalidate();
    const token = scope.begin();
    try {
      const result = await readTargetComparisonSetup(api, source, draft, () =>
        scope.current(token),
      );
      if (!scope.current(token)) return;
      if (!result.policy)
        setMessage("Canlı karşılaştırma sağlayıcısı kabulü bekleniyor.");
      else if (result.receipt?.status !== "NOT_REQUESTED") {
        setMessage("Mevcut karşılaştırma durumu yenilendi.");
        await onRefresh();
      } else setPolicy(result.policy);
    } catch {
      if (scope.current(token))
        setMessage(
          "Karşılaştırma koşulları doğrulanamadı. Yeni işlem gönderilmedi.",
        );
    }
  }
  async function start() {
    if (!policy || !accepted) return;
    const token = scope.begin();
    setAccepted(false);
    setPolicy(null);
    try {
      await startTargetComparison(api, source, draft, policy, accepted, () =>
        scope.current(token),
      );
      if (scope.current(token)) await onRefresh();
    } catch {
      if (scope.current(token))
        setMessage(
          "İstek sonucu doğrulanamadı. Yeni işlem göndermeden karşılaştırma durumunu yenileyin.",
        );
    }
  }
  return (
    <section aria-label="Ayrı hedef görünüm karşılaştırma izni">
      {!policy ? (
        <button type="button" disabled={busy} onClick={() => void run(setup)}>
          Karşılaştırma koşullarını göster
        </button>
      ) : (
        <>
          <p>{policy.notice}</p>
          <label>
            <input
              type="checkbox"
              checked={accepted}
              disabled={busy}
              onChange={(event) => setAccepted(event.target.checked)}
            />
            İki fotoğrafın ayrı amaçla karşılaştırılmasına izin veriyorum.
          </label>
          <button
            type="button"
            disabled={busy || !accepted}
            onClick={() => void run(start)}
          >
            Karşılaştırmayı başlat
          </button>
          <button type="button" disabled={busy} onClick={scope.invalidate}>
            Vazgeç
          </button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}

export function DesiredLookPhotoPair({
  api,
  session,
  sourceConsentId,
  draft,
  busy,
  run,
}: Omit<Props, "onRefresh"> & { draft: ExistingDesiredLook["draft"] }) {
  const [pair, setPair] = useState<
    Awaited<ReturnType<typeof readTargetPhotoPair>> & { token: number }
  >();
  const [loaded, setLoaded] = useState<number[]>([]);
  const [message, setMessage] = useState("");
  const clear = useCallback(() => {
    setPair(undefined);
    setLoaded([]);
    setMessage("");
  }, []);
  const scope = usePrivateEpoch(clear, draft.expiresAt);
  useEffect(() => {
    if (!pair) return;
    const timer = setTimeout(
      scope.invalidate,
      Math.max(0, pair.expiresAt - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pair, scope.invalidate]);
  async function open() {
    scope.invalidate();
    const token = scope.begin();
    try {
      const result = await readTargetPhotoPair(
        api,
        { session, consentId: sourceConsentId },
        draft,
        () => scope.current(token),
      );
      if (scope.current(token)) setPair({ ...result, token });
    } catch {
      if (scope.current(token))
        setMessage(
          "İki özel fotoğraf birlikte doğrulanamadı. Hiçbiri gösterilmedi.",
        );
    }
  }
  return (
    <section aria-label="Kendi fotoğrafım ve hedef görünüm">
      <button
        type="button"
        disabled={busy && !pair}
        onClick={() => (pair ? scope.invalidate() : void run(open))}
      >
        {pair ? "Fotoğrafları gizle" : "İki özel fotoğrafı aç"}
      </button>
      {message && <p role="status">{message}</p>}
      {pair && (
        <>
          {loaded.length !== 2 && (
            <p role="status">İki fotoğraf hazırlanıyor…</p>
          )}
          <div
            className="passport-photo-pair"
            style={{ visibility: loaded.length === 2 ? "visible" : "hidden" }}
            aria-hidden={loaded.length !== 2}
          >
            {[
              { uri: pair.sourceUri, label: "Kendi fotoğrafım" },
              { uri: pair.targetUri, label: "Hedef görünüm" },
            ].map((frame, index) => (
              <figure className="passport-photo-slot" key={index}>
                <div className="passport-photo-frame">
                  <img
                    src={frame.uri}
                    alt={frame.label}
                    onLoad={() => {
                      if (!scope.current(pair.token)) return;
                      if (Date.now() >= pair.expiresAt || document.hidden) {
                        scope.invalidate();
                        return;
                      }
                      setLoaded((old) =>
                        old.includes(index) ? old : [...old, index],
                      );
                    }}
                    onError={() => {
                      scope.invalidate();
                      setMessage(
                        "Fotoğraf çifti açılamadı. Hiçbiri gösterilmedi.",
                      );
                    }}
                  />
                </div>
                <figcaption>{frame.label}</figcaption>
              </figure>
            ))}
          </div>
          <p>
            Görsel önizleme; benzerlik ölçümü veya sonuç garantisi değildir.
          </p>
        </>
      )}
    </section>
  );
}
