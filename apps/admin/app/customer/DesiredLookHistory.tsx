"use client";
import { useEffect, useRef, useState } from "react";
import {
  activeWindow,
  readExistingDesiredLook,
  withdrawExistingDesiredLookComparison,
  withdrawExistingDesiredLookPhoto,
  visualFindingFields,
  VISUAL_TARGET_COSMETIC_SERVICE_TERMS,
  type ExistingDesiredLook,
  type MvpApiClient,
  type MvpVisualSession,
} from "@beauty-platform/types";
import {
  DesiredLookCreate,
  DesiredLookComparisonStart,
  DesiredLookPhotoPair,
} from "./DesiredLookWritePanels";
import { VisualExpertOptions } from "./VisualExpertOptions";
import type { VisualPrivacyOperation } from "./VisualPermissionCenter";
import type { CustomerBookingOffer } from "./CustomerBooking";
const statuses = {
  NOT_REQUESTED: "Ayrı karşılaştırma izniyle henüz sonuç oluşturulmadı.",
  RUNNING: "Karşılaştırma işleniyor. Yeniden başlatmadan durumunu kontrol et.",
  FAILED: "Karşılaştırma doğrulanamadı.",
  EXPIRED: "Karşılaştırma süresi doldu.",
  POLICY_CHANGED: "İzin koşulları değişti. Eski sonuç gösterilmiyor.",
  REVOKED: "Karşılaştırma izni geri çekildi.",
} as const;
const differences = {
  SAME_VISIBLE_CATEGORY: "Aynı görünür kategori",
  DIFFERENT_VISIBLE_CATEGORY: "Farklı görünür kategori",
  NOT_ASSESSABLE: "Karşılaştırılamadı",
} as const;

export function DesiredLookHistory({
  api,
  session,
  sourceConsentId,
  bookingSetting,
  onOffer,
  busy,
  run,
  privacyOperation,
}: {
  api: MvpApiClient;
  session: MvpVisualSession;
  sourceConsentId: string;
  bookingSetting?: string;
  onOffer: (offer: CustomerBookingOffer) => void;
  privacyOperation: VisualPrivacyOperation;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [state, setState] = useState<ExistingDesiredLook | null>(null);
  const [message, setMessage] = useState("");
  const [term, setTerm] = useState("");
  const epoch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function clear() {
    epoch.current++;
    clearTimeout(timer.current);
    setState(null);
    setTerm("");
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
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", clear);
    };
  }, []);
  const current = (id: number) =>
    epoch.current === id && !document.hidden && activeWindow(session.expiresAt);
  async function load() {
    clear();
    const id = epoch.current;
    try {
      const result = await readExistingDesiredLook(
        api,
        session,
        sourceConsentId,
        () => current(id),
      );
      if (!current(id)) return;
      if (!result) {
        setMessage("Bu rapora bağlı geçerli hedef görünüm taslağı bulunmuyor.");
        return;
      }
      if (result.draft.consentId === sourceConsentId) {
        setMessage(
          "Hedef fotoğraf izni ayrı olarak doğrulanamadı. Sonuç gösterilmedi.",
        );
        return;
      }
      setState(result);
      timer.current = setTimeout(
        () => {
          if (epoch.current === id) clear();
        },
        Math.max(
          0,
          Math.min(
            2_147_483_647,
            Date.parse(result.draft.expiresAt) - Date.now(),
            ...(result.receipt
              ? [Date.parse(result.receipt.expiresAt) - Date.now()]
              : []),
          ),
        ),
      );
    } catch {
      if (current(id))
        setMessage("Hedef görünüm erişimi doğrulanamadı. Sonuç gösterilmedi.");
    }
  }
  async function withdraw() {
    if (
      !state ||
      !window.confirm(
        "Yalnızca iki fotoğrafın karşılaştırılması için verdiğin izin geri çekilecek. Hedef fotoğraf izni ayrı kalır. Onaylıyor musun?",
      )
    )
      return;
    const { draft } = state;
    clear();
    await privacyOperation(async () => {
      const status = await withdrawExistingDesiredLookComparison(
        api,
        session,
        draft,
      );
      return status === "REVOKED"
        ? "Karşılaştırma izni geri çekildi. AI sonucu silindi; hedef fotoğraf izni ayrı kaldı."
        : "Bu hedef için ayrı karşılaştırma izni bulunmuyor.";
    });
  }
  async function withdrawPhoto() {
    if (
      !state ||
      !window.confirm(
        "Hedef fotoğraf izni ve bağlı karşılaştırma erişimi kapatılacak. Kendi analiz fotoğrafına ait izin değişmeyecek. Onaylıyor musun?",
      )
    )
      return;
    const { draft } = state;
    clear();
    await privacyOperation(async () => {
      await withdrawExistingDesiredLookPhoto(
        api,
        session,
        draft,
        sourceConsentId,
      );
      return "Hedef fotoğraf izni geri çekildi. Fiziksel silme bekleniyor.";
    });
  }
  const findings = state?.receipt?.comparison;
  const fields = visualFindingFields(session.area);
  return (
    <section aria-label="Hedef görünüm danışmanlığım">
      <h4>Hedef görünüm danışmanlığım</h4>
      <div className="passport-visit-actions">
        <button type="button" disabled={busy} onClick={() => void run(load)}>
          {state ? "Durumu yenile" : "Mevcut hedef görünümü göster"}
        </button>
        {state && (
          <button type="button" onClick={clear}>
            Kapat
          </button>
        )}
      </div>
      {message && <p role="status">{message}</p>}
      {!state && (
        <DesiredLookCreate
          api={api}
          session={session}
          sourceConsentId={sourceConsentId}
          busy={busy}
          run={run}
          onRefresh={load}
        />
      )}
      {state && activeWindow(state.draft.expiresAt) && (
        <>
          <p>
            Hedef fotoğrafa ait izin sonu ·{" "}
            {new Date(state.draft.expiresAt).toLocaleString("tr-TR")}
          </p>
          <DesiredLookPhotoPair
            key={state.draft.targetPhotoId + ":photos"}
            api={api}
            session={session}
            sourceConsentId={sourceConsentId}
            draft={state.draft}
            busy={busy}
            run={run}
          />
          {state.status === "POLICY_REQUIRED" && (
            <p>Canlı sağlayıcı kabulü bekleniyor; sonuç gösterilmiyor.</p>
          )}
          {state.status === "UNAVAILABLE" && (
            <p>Karşılaştırma doğrulanamadı; sonuç gösterilmiyor.</p>
          )}
          {state.receipt && state.receipt.status !== "READY" && (
            <p>{statuses[state.receipt.status]}</p>
          )}
          {state.receipt?.status === "NOT_REQUESTED" && (
            <DesiredLookComparisonStart
              key={state.draft.targetPhotoId}
              api={api}
              session={session}
              sourceConsentId={sourceConsentId}
              draft={state.draft}
              busy={busy}
              run={run}
              onRefresh={load}
            />
          )}
          {findings &&
            state.receipt &&
            activeWindow(state.receipt.expiresAt) && (
              <div className="passport-visit-products">
                <p>
                  AI ön değerlendirmesi. Benzerlik yüzdesi, kimlik, tıbbi
                  uygunluk veya işlem sonucu değildir.
                </p>
                {findings.status === "NEEDS_INFORMATION" && (
                  <p>
                    Ortak değerlendirilebilir özellik bulunamadı. Uzman görüşüne
                    ihtiyaç var.
                  </p>
                )}
                <dl>
                  {findings.items.map((row) => (
                    <div key={row.feature}>
                      <dt>{fields[row.feature]!.label}</dt>
                      <dd>
                        Kendi fotoğrafım:{" "}
                        {fields[row.feature]!.values[row.current]}
                      </dd>
                      <dd>Hedef: {fields[row.feature]!.values[row.target]}</dd>
                      <dd>{differences[row.difference]}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          {findings?.status === "CONSULTATION" &&
            state.receipt &&
            activeWindow(state.receipt.expiresAt) && (
              <>
                <label>
                  Danışmak istediğin kozmetik hizmet{" "}
                  <select
                    value={term}
                    disabled={busy}
                    onChange={(event) => setTerm(event.target.value)}
                  >
                    <option value="">Hizmet seç</option>
                    {VISUAL_TARGET_COSMETIC_SERVICE_TERMS[session.area].map(
                      (value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                {term && (
                  <VisualExpertOptions
                    key={state.draft.targetPhotoId + ":" + term}
                    api={api}
                    session={session}
                    busy={busy}
                    run={run}
                    bookingSetting={bookingSetting}
                    onOffer={onOffer}
                    target={{
                      targetPhotoId: state.draft.targetPhotoId,
                      attempts: session.attempts,
                      serviceTerm: term,
                    }}
                    expiresAt={state.receipt.expiresAt}
                  />
                )}
              </>
            )}
          <button
            type="button"
            disabled={
              busy ||
              state.receipt?.status === "REVOKED" ||
              state.receipt?.status === "NOT_REQUESTED"
            }
            onClick={() => void run(withdraw)}
          >
            Karşılaştırma iznini geri çek
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(withdrawPhoto)}
          >
            Hedef fotoğraf iznini geri çek
          </button>
        </>
      )}
      <p>
        Yeni hedef fotoğrafı veya analiz oluşturmak için ORZELL mobil
        danışmanlık panelini kullanabilirsin.
      </p>
    </section>
  );
}
