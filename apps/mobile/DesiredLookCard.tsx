import { useEffect, useRef, useState } from "react";
import { AppState, Image, Platform, Pressable, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  DESIRED_LOOK_NOTICE,
  type MvpApiClient,
  type MvpCatalog,
  type DesiredLookPhotoPreview,
  type MvpVisualSession,
  type PhotoCapability,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";
import { DesiredLookComparisonCard } from "./DesiredLookComparisonCard";
import {
  desiredLookPolicy,
  desiredLookPreviewUri,
  readDesiredLookDraft,
} from "./desired-look-view";
import {
  pickVisualPhoto,
  scopedVisualConsent,
  scopedVisualPhoto,
  type VisualPhotoSource,
} from "./visual-photo-picker";
import {
  prepareWebPhoto,
  checkConsultationFrame,
  PhotoPreparationError,
} from "./photo-upload";
import { activeWindow } from "./visual-window";
import { confirmWithdrawal, withUploadConsent } from "./visual-upload-consent";

type LocalPhoto = {
  uri: string;
  cleanup: () => void;
  append: (form: FormData) => void;
};

// The local photo is a transient visual aid; never auto-upload or imply that
// the image has been assessed. The optional private draft requires its own
// server-reviewed purpose, per-image rights confirmation and explicit action.
export function DesiredLookCard({
  session,
  api,
  choose,
  scope,
  parentBusy,
}: {
  session: MvpVisualSession;
  api: MvpApiClient;
  choose: (
    catalog: MvpCatalog,
    serviceId: string,
    staffId: string,
  ) => Promise<void>;
  scope: () => () => boolean;
  parentBusy: boolean;
}) {
  const p = useOrzellPalette();
  const [rights, setRights] = useState(false);
  const [image, setImage] = useState<string>();
  const [policy, setPolicy] = useState<PhotoCapability["policy"]>(null);
  const [accepted, setAccepted] = useState(false);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [grant, setGrant] = useState<string>();
  const [targetId, setTargetId] = useState<string>();
  const local = useRef<LocalPhoto | undefined>(undefined);
  const epoch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const picking = useRef(false);

  function release() {
    clearTimeout(timer.current);
    local.current?.cleanup();
    local.current = undefined;
  }
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active" || picking.current) return;
      epoch.current++;
      release();
      setImage(undefined);
      setPolicy(null);
      setAccepted(false);
      setRights(false);
      setBusy(false);
    });
    return () => {
      listener.remove();
      epoch.current++;
      release();
    };
  }, []);

  function clear() {
    epoch.current++;
    release();
    setImage(undefined);
    setPolicy(null);
    setAccepted(false);
    setRights(false);
    setStatus("");
    setBusy(false);
  }

  async function pick(source: VisualPhotoSource) {
    if (!rights || busy || grant) return;
    const id = ++epoch.current;
    release();
    setImage(undefined);
    setPolicy(null);
    setAccepted(false);
    setStatus("");
    setBusy(true);
    let prepared: LocalPhoto | undefined;
    const current = () =>
      epoch.current === id && activeWindow(session.expiresAt);
    try {
      picking.current = true;
      const result = await pickVisualPhoto(
        ImagePicker,
        source,
        Platform.OS,
        current,
      );
      picking.current = false;
      if (!current() || !result || result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      checkConsultationFrame(asset.width, asset.height);
      if (Platform.OS === "web") {
        const blob = await prepareWebPhoto(asset, {
          requireConsultationFrame: true,
        });
        const uri = URL.createObjectURL(blob);
        prepared = {
          uri,
          cleanup: () => URL.revokeObjectURL(uri),
          append: (form) => form.append("photo", blob, "target.jpg"),
        };
      } else {
        const { prepareDevicePhoto, appendDevicePhoto } =
          await import("./native-photo-expo");
        const photo = await prepareDevicePhoto(asset, undefined, {
          requireConsultationFrame: true,
        });
        prepared = {
          uri: photo.uri,
          cleanup: photo.cleanup,
          append: (form) => appendDevicePhoto(form, photo),
        };
      }
      if (
        !current() ||
        (AppState.currentState != null && AppState.currentState !== "active")
      )
        return;
      local.current = prepared;
      setImage(prepared.uri);
      prepared = undefined;
      timer.current = setTimeout(
        () => {
          clear();
        },
        Math.min(120000, Date.parse(session.expiresAt) - Date.now()),
      );
      try {
        const next = desiredLookPolicy(
          await api.request(
            "/mvp/v1/visual/targets/policy?area=" + session.area,
          ),
          session.area,
        );
        if (current()) setPolicy(next);
      } catch {
        // A failed policy lookup leaves the target local-only.
        if (current()) setPolicy(null);
      }
    } catch (error) {
      if (current())
        setStatus(
          error instanceof PhotoPreparationError
            ? error.message
            : "Hedef fotoğraf hazırlanamadı.",
        );
    } finally {
      picking.current = false;
      prepared?.cleanup();
      if (current()) setBusy(false);
    }
  }

  async function upload() {
    if (!rights || !accepted || !policy || !local.current || busy || grant)
      return;
    const id = epoch.current;
    const current = () =>
      epoch.current === id &&
      activeWindow(session.expiresAt) &&
      (AppState.currentState == null || AppState.currentState === "active");
    setBusy(true);
    setStatus("");
    let newGrant: string | undefined;
    try {
      const fresh = desiredLookPolicy(
        await api.request("/mvp/v1/visual/targets/policy?area=" + session.area),
        session.area,
      );
      if (!current()) return;
      if (
        !fresh ||
        fresh.version !== policy.version ||
        fresh.notice !== policy.notice ||
        fresh.retentionHours !== policy.retentionHours
      ) {
        setPolicy(fresh);
        setAccepted(false);
        setStatus("İzin koşulları değişti. Fotoğraf gönderilmedi.");
        return;
      }
      const receipt = await api.request<{
        id: string;
        area: string;
        purpose: string;
        policyVersion: string;
        expiresAt: string;
      }>("/mvp/v1/visual/targets/consents", "POST", {
        area: session.area,
        policyVersion: fresh.version,
        acceptedNotice: fresh.notice,
        acceptedRetentionHours: fresh.retentionHours,
        accepted: true,
        rightsConfirmed: true,
      });
      if (
        !scopedVisualConsent(receipt, session.area, fresh.version) ||
        receipt.purpose !== "DESIRED_LOOK" ||
        !activeWindow(receipt.expiresAt)
      )
        throw new Error();
      newGrant = receipt.id;
      const result = await withUploadConsent(
        async () => {
          if (!current() || !local.current) return null;
          const form = new FormData();
          local.current.append(form);
          const photo = await api.request<{
            id: string;
            area: string;
            purpose: string;
            expiresAt: string;
          }>(
            "/mvp/v1/visual/targets/upload/" +
              receipt.id +
              "?area=" +
              session.area,
            "POST",
            form,
            { multipart: true, timeoutMs: 45000 },
          );
          if (
            !current() ||
            !scopedVisualPhoto(photo, session.area) ||
            photo.purpose !== "DESIRED_LOOK" ||
            !activeWindow(photo.expiresAt)
          )
            return null;
          const linked = readDesiredLookDraft(
            session,
            await api.request(
              "/mvp/v1/visual/sessions/" +
                encodeURIComponent(session.id) +
                "/target",
              "POST",
              {
                area: session.area,
                expectedAttempt: session.attempts,
                targetPhotoId: photo.id,
              },
            ),
          );
          if (
            !current() ||
            linked.draft?.targetPhotoId !== photo.id ||
            linked.draft.consentId !== receipt.id
          )
            return null;
          return photo;
        },
        () =>
          confirmWithdrawal(() =>
            api.request(
              "/mvp/v1/photos/consents/" + receipt.id + "/withdraw",
              "POST",
            ),
          ),
        () => {
          newGrant = undefined;
        },
        () => {
          if (current())
            setStatus(
              "Hedef izninin geri çekildiği doğrulanamadı; izinlerim bölümünü kontrol edin.",
            );
        },
      );
      if (result && current()) {
        setGrant(receipt.id);
        setTargetId(result.id);
        setStatus(
          "Özel hedef fotoğrafı bu danışmanlığa bağlandı. Karşılaştırma koşulları ayrıca doğrulanır.",
        );
      }
    } catch {
      if (current())
        setStatus(
          "Hedef yüklemesi doğrulanamadı. İzinlerim bölümünü kontrol edin.",
        );
    } finally {
      if (current()) {
        setBusy(false);
        if (newGrant) setGrant(newGrant);
      }
    }
  }

  async function restoreDraft() {
    if (busy || grant) return;
    const id = ++epoch.current;
    release();
    setImage(undefined);
    setPolicy(null);
    setAccepted(false);
    setRights(false);
    setBusy(true);
    setStatus("");
    const current = () =>
      epoch.current === id &&
      activeWindow(session.expiresAt) &&
      (AppState.currentState == null || AppState.currentState === "active");
    try {
      const value = readDesiredLookDraft(
        session,
        await api.request(
          "/mvp/v1/visual/sessions/" +
            encodeURIComponent(session.id) +
            "/target?area=" +
            session.area,
        ),
      );
      if (!current()) return;
      if (!value.draft) {
        setStatus("Bu danışmanlığa bağlı geçerli hedef fotoğrafı yok.");
        return;
      }
      setGrant(value.draft.consentId);
      setTargetId(value.draft.targetPhotoId);
      setStatus(
        "Özel hedef taslağı hazır. Karşılaştırma koşulları ayrıca doğrulanır.",
      );
    } catch {
      if (current()) setStatus("Kayıtlı hedefe erişim doğrulanamadı.");
    } finally {
      if (current()) setBusy(false);
    }
  }

  async function preview() {
    if (!targetId || busy || !grant) return;
    const id = ++epoch.current;
    release();
    setImage(undefined);
    setBusy(true);
    setStatus("");
    const current = () =>
      epoch.current === id &&
      activeWindow(session.expiresAt) &&
      (AppState.currentState == null || AppState.currentState === "active");
    try {
      const value = await api.request<DesiredLookPhotoPreview>(
        "/mvp/v1/visual/sessions/" +
          encodeURIComponent(session.id) +
          "/target/" +
          encodeURIComponent(targetId) +
          "/preview?area=" +
          session.area,
      );
      if (!current()) return;
      const uri = desiredLookPreviewUri(session, targetId, value);
      if (!uri) throw new Error();
      setImage(uri);
      timer.current = setTimeout(
        clear,
        Math.min(30000, Date.parse(value.expiresAt) - Date.now()),
      );
    } catch {
      if (current()) setStatus("Özel hedef fotoğrafına erişim doğrulanamadı.");
    } finally {
      if (current()) setBusy(false);
    }
  }

  async function withdraw() {
    if (!grant || busy) return;
    setBusy(true);
    try {
      await confirmWithdrawal(() =>
        api.request("/mvp/v1/photos/consents/" + grant + "/withdraw", "POST"),
      );
      setGrant(undefined);
      setTargetId(undefined);
      clear();
      setStatus("Hedef izni geri çekildi. Fiziksel silme bekleniyor.");
    } catch {
      setStatus("Geri çekme doğrulanamadı. İzinlerim bölümünü kontrol edin.");
      setBusy(false);
    }
  }
  const action = (label: string, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 44,
        flex: 1,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: p.border,
        backgroundColor: p.surface,
        alignItems: "center",
        justifyContent: "center",
        padding: 8,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{ color: p.lavender, fontWeight: "600", textAlign: "center" }}
      >
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View
      style={{
        gap: 10,
        borderWidth: 1,
        borderColor: p.border,
        borderRadius: 18,
        padding: 14,
        backgroundColor: p.surface,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="passport" size={18} />
        <Text style={{ fontWeight: "700", flex: 1 }}>İstediğim görünüm</Text>
      </View>
      <Text>
        Kendi analizinden ayrı bir hedef fotoğraf seç. Canlı karşılaştırma
        bağımsız sağlayıcı kabulü bekliyor; sonuç veya benzerlik puanı
        gösterilmez.
      </Text>
      {!grant && (
        <>
          {!image &&
            action("Kayıtlı hedefi getir", () => void restoreDraft(), busy)}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: rights }}
            disabled={busy}
            onPress={() => {
              if (rights) clear();
              else setRights(true);
            }}
            style={{
              minHeight: 44,
              flexDirection: "row",
              gap: 8,
              alignItems: "center",
            }}
          >
            <Text style={{ color: p.lavender }}>{rights ? "✓" : "○"}</Text>
            <Text style={{ flex: 1 }}>{DESIRED_LOOK_NOTICE}</Text>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {action(
              "Galeriden seç",
              () => void pick("gallery"),
              !rights || busy,
            )}
            {Platform.OS !== "web" &&
              action("Kamera", () => void pick("camera"), !rights || busy)}
          </View>
        </>
      )}
      {image && (
        <>
          <Image
            accessibilityLabel="Hedef görünümün özel önizlemesi"
            source={{ uri: image }}
            style={{
              height: 200,
              width: "100%",
              backgroundColor: p.background,
              borderRadius: 14,
            }}
            resizeMode="contain"
            onError={clear}
          />
          <Text>
            {grant
              ? "Özel hedef önizlemesi"
              : "Yalnızca cihazında • geçici önizleme"}
          </Text>
          {policy && !grant && (
            <>
              <Text>{policy.notice}</Text>
              <Text>
                Saklama süresi: {policy.retentionHours} saat. Yükleme canlı AI
                analizi başlatmaz.
              </Text>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: accepted }}
                disabled={busy}
                onPress={() => setAccepted(!accepted)}
                style={{
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <Text style={{ color: p.lavender }}>
                  {accepted ? "✓" : "○"}
                </Text>
                <Text style={{ flex: 1 }}>
                  Bu özel hedef yüklemesine izin veriyorum.
                </Text>
              </Pressable>
              {action(
                "Hedefi güvenli yükle",
                () => void upload(),
                !accepted || busy,
              )}
            </>
          )}
          {!busy && action("Önizlemeyi kapat", clear)}
        </>
      )}
      {grant &&
        targetId &&
        !image &&
        action("Özel hedef fotoğrafını göster", () => void preview(), busy)}
      {grant && targetId && (
        <DesiredLookComparisonCard
          key={targetId}
          session={session}
          targetId={targetId}
          api={api}
          choose={choose}
          scope={() => {
            const id = epoch.current,
              allowed = scope();
            return () =>
              epoch.current === id &&
              allowed() &&
              activeWindow(session.expiresAt);
          }}
          parentBusy={busy || parentBusy}
        />
      )}
      {grant && action("Hedef iznini geri çek", () => void withdraw(), busy)}
      {status ? <Text accessibilityRole="alert">{status}</Text> : null}
    </View>
  );
}
