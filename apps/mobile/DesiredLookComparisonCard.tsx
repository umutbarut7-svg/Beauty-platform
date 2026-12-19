import { useEffect, useRef, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import {
  visualFindingFields,
  VISUAL_TARGET_COSMETIC_SERVICE_TERMS,
  type MvpApiClient,
  type MvpCatalog,
  type MvpVisualSession,
  type DesiredLookComparisonReceipt,
  type PhotoCapability,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import {
  comparisonPolicy,
  comparisonReceipt,
} from "./desired-look-comparison-view";
import { activeWindow } from "./visual-window";
import { StudioIcon } from "./StudioIcon";
import { VisualExpertOptionsCard } from "./VisualExpertOptionsCard";

export function DesiredLookComparisonCard({
  session,
  targetId,
  api,
  choose,
  scope,
  parentBusy,
}: {
  session: MvpVisualSession;
  targetId: string;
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
  const [policy, setPolicy] = useState<PhotoCapability["policy"]>(null);
  const [consent, setConsent] = useState(false);
  const [selectedService, setSelectedService] = useState<string>();
  const [receipt, setReceipt] = useState<DesiredLookComparisonReceipt | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const url =
    "/mvp/v1/visual/sessions/" +
    encodeURIComponent(session.id) +
    "/target/comparison";
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") return;
      epoch.current++;
      clearTimeout(timer.current);
      setReceipt(null);
      setSelectedService(undefined);
      setPolicy(null);
      setConsent(false);
      setBusy(false);
    });
    return () => {
      epoch.current++;
      clearTimeout(timer.current);
      subscription.remove();
    };
  }, []);
  function active(id: number) {
    return (
      epoch.current === id &&
      activeWindow(session.expiresAt) &&
      (AppState.currentState == null || AppState.currentState === "active")
    );
  }
  function show(result: DesiredLookComparisonReceipt) {
    setReceipt(result);
    setSelectedService(undefined);
    clearTimeout(timer.current);
    timer.current = setTimeout(
      () => {
        epoch.current++;
        setReceipt(null);
        setSelectedService(undefined);
        setBusy(false);
        setConsent(false);
        setPolicy(null);
      },
      Math.min(120000, Date.parse(result.expiresAt) - Date.now()),
    );
  }
  async function check() {
    if (busy || parentBusy) return;
    const id = ++epoch.current;
    clearTimeout(timer.current);
    setBusy(true);
    setConsent(false);
    setReceipt(null);
    setSelectedService(undefined);
    setMessage("");
    try {
      const next = comparisonPolicy(
        await api.request(
          "/mvp/v1/visual/targets/comparison-policy?area=" + session.area,
        ),
        session.area,
      );
      if (!active(id)) return;
      setPolicy(next);
      if (!next) {
        setMessage("Canlı sağlayıcı kabulü bekleniyor.");
        return;
      }
      const result = comparisonReceipt(
        session,
        targetId,
        await api.request(url + "?area=" + session.area),
      );
      if (active(id)) show(result);
    } catch {
      if (active(id)) setMessage("Karşılaştırma durumu doğrulanamadı.");
    } finally {
      if (active(id)) setBusy(false);
    }
  }
  async function start() {
    if (
      busy ||
      parentBusy ||
      !policy ||
      !consent ||
      receipt?.status !== "NOT_REQUESTED"
    )
      return;
    const id = ++epoch.current;
    clearTimeout(timer.current);
    setBusy(true);
    setMessage("");
    try {
      const fresh = comparisonPolicy(
        await api.request(
          "/mvp/v1/visual/targets/comparison-policy?area=" + session.area,
        ),
        session.area,
      );
      if (!active(id)) return;
      if (
        !fresh ||
        fresh.version !== policy.version ||
        fresh.notice !== policy.notice ||
        fresh.retentionHours !== policy.retentionHours
      ) {
        setPolicy(fresh);
        setConsent(false);
        setMessage("İzin koşulları değişti. Karşılaştırma başlatılmadı.");
        return;
      }
      const result = comparisonReceipt(
        session,
        targetId,
        await api.request(url, "POST", {
          area: session.area,
          expectedAttempt: session.attempts,
          targetPhotoId: targetId,
          policyVersion: policy.version,
          acceptedNotice: policy.notice,
          acceptedRetentionHours: policy.retentionHours,
          accepted: true,
        }),
      );
      if (active(id)) {
        show(result);
        setConsent(false);
      }
    } catch {
      if (active(id)) {
        setReceipt(null);
        setConsent(false);
        setMessage(
          "İstek sonucu doğrulanamadı. Yeni işlem başlatmadan durumunu kontrol edin.",
        );
      }
    } finally {
      if (active(id)) setBusy(false);
    }
  }
  async function withdraw() {
    if (busy || parentBusy) return;
    const id = ++epoch.current;
    clearTimeout(timer.current);
    setReceipt(null);
    setSelectedService(undefined);
    setConsent(false);
    setBusy(true);
    setMessage("");
    try {
      const result = await api.request<{
        status: string;
        comparisonOutputCleared?: boolean;
      }>(url + "/withdraw", "POST", {
        area: session.area,
        expectedAttempt: session.attempts,
        targetPhotoId: targetId,
      });
      if (!active(id)) return;
      if (
        result.status === "REVOKED" &&
        result.comparisonOutputCleared === true
      )
        setMessage(
          "Karşılaştırma izni geri çekildi. Hedef fotoğraf izni ayrı olarak korunuyor.",
        );
      else if (result.status === "NOT_REQUESTED")
        setMessage("Bu hedef için ayrı karşılaştırma izni bulunmuyor.");
      else throw new Error();
      setPolicy(null);
    } catch {
      if (active(id))
        setMessage("Karşılaştırma izninin geri çekildiği doğrulanamadı.");
    } finally {
      if (active(id)) setBusy(false);
    }
  }
  const action = (label: string, run: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || parentBusy}
      onPress={run}
      style={{
        minHeight: 44,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: p.border,
        alignItems: "center",
        justifyContent: "center",
        padding: 8,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ color: p.lavender, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
  const findings = receipt?.comparison;
  const fields = visualFindingFields(session.area);
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: p.border,
        paddingTop: 12,
        gap: 10,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="passport" size={17} />
        <Text style={{ fontWeight: "700", flex: 1 }}>
          Görünüm karşılaştırması
        </Text>
      </View>
      {action("Karşılaştırma durumunu kontrol et", () => void check(), busy)}
      {action(
        "Yalnız karşılaştırma iznini geri çek",
        () => void withdraw(),
        busy,
      )}
      {policy && receipt?.status === "NOT_REQUESTED" && (
        <>
          <Text>{policy.notice}</Text>
          <Text>
            Sonuç saklama süresi en fazla {policy.retentionHours} saat.
          </Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent }}
            disabled={busy || parentBusy}
            onPress={() => setConsent(!consent)}
            style={{
              minHeight: 44,
              flexDirection: "row",
              gap: 8,
              alignItems: "center",
            }}
          >
            <Text style={{ color: p.lavender }}>{consent ? "✓" : "○"}</Text>
            <Text style={{ flex: 1 }}>
              Bu iki fotoğrafın karşılaştırılmasına izin veriyorum.
            </Text>
          </Pressable>
          {action(
            "Görünümleri değerlendir",
            () => void start(),
            busy || !consent,
          )}
        </>
      )}
      {receipt &&
        receipt.status !== "READY" &&
        receipt.status !== "NOT_REQUESTED" && (
          <Text accessibilityRole="alert">
            {
              (
                {
                  RUNNING:
                    "Karşılaştırma işleniyor. Yeniden başlatma; durumu kontrol et.",
                  FAILED: "Karşılaştırma doğrulanamadı.",
                  EXPIRED: "Karşılaştırma süresi doldu.",
                  POLICY_CHANGED:
                    "İzin koşulları değişti; eski sonuç gösterilmiyor.",
                  REVOKED: "Karşılaştırma izni geri çekildi.",
                } as const
              )[receipt.status]
            }
          </Text>
        )}
      {findings && (
        <>
          <Text style={{ color: p.muted }}>
            AI ön değerlendirmesi. Benzerlik yüzdesi, kimlik, tıbbi uygunluk
            veya işlem sonucu değildir.
          </Text>
          {findings.status === "NEEDS_INFORMATION" && (
            <Text accessibilityRole="alert">
              Ortak değerlendirilebilir özellik bulunamadı. Uzman görüşüne
              ihtiyaç var.
            </Text>
          )}
          {findings.items.map((row) => (
            <View
              key={row.feature}
              style={{
                borderWidth: 1,
                borderColor: p.border,
                borderRadius: 12,
                padding: 10,
                gap: 5,
              }}
            >
              <Text style={{ fontWeight: "600" }}>
                {fields[row.feature]!.label}
              </Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.muted }}>Kendi fotoğrafım</Text>
                  <Text>{fields[row.feature]!.values[row.current]}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: p.muted }}>Hedef</Text>
                  <Text>{fields[row.feature]!.values[row.target]}</Text>
                </View>
              </View>
              <Text style={{ color: p.lavender }}>
                {
                  (
                    {
                      SAME_VISIBLE_CATEGORY: "Aynı görünür kategori",
                      DIFFERENT_VISIBLE_CATEGORY: "Farklı görünür kategori",
                      NOT_ASSESSABLE: "Karşılaştırılamadı",
                    } as const
                  )[row.difference]
                }
              </Text>
            </View>
          ))}
        </>
      )}
      {findings?.status === "CONSULTATION" && receipt?.status === "READY" && (
        <View style={{ gap: 8 }}>
          <Text style={{ fontWeight: "700" }}>Hedefin için uzman seç</Text>
          <Text style={{ color: p.muted, fontSize: 13 }}>
            İstediğin kozmetik hizmeti kendin seç; sakal, kaş veya kirpik seçimi
            bir AI analizi ya da uygunluk sonucu değildir. Fotoğrafların veya
            raporun uzmanla paylaşılmaz; kişisel değerlendirmeyi uzman yapar.
          </Text>
          {!selectedService && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {VISUAL_TARGET_COSMETIC_SERVICE_TERMS[session.area].map(
                (term) => (
                  <Pressable
                    key={term}
                    accessibilityRole="button"
                    disabled={busy || parentBusy}
                    onPress={() => setSelectedService(term)}
                    style={{
                      minHeight: 44,
                      borderWidth: 1,
                      borderColor: p.border,
                      borderRadius: 12,
                      padding: 10,
                      justifyContent: "center",
                    }}
                  >
                    <Text>{term}</Text>
                  </Pressable>
                ),
              )}
            </View>
          )}
          {selectedService && (
            <>
              {action(
                "Hedef hizmeti değiştir",
                () => setSelectedService(undefined),
                busy,
              )}
              <VisualExpertOptionsCard
                key={targetId + ":" + selectedService}
                api={api}
                session={session}
                busy={busy || parentBusy}
                target={{
                  targetPhotoId: targetId,
                  attempts: session.attempts,
                  serviceTerm: selectedService,
                }}
                scope={() => {
                  const id = epoch.current,
                    allowed = scope();
                  return () =>
                    active(id) && allowed() && activeWindow(receipt.expiresAt);
                }}
                choose={choose}
              />
            </>
          )}
          <Text style={{ color: p.muted, fontSize: 12 }}>
            Tıbbi estetik işlemleri için yetkili sağlık uzmanına danış.
          </Text>
        </View>
      )}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
    </View>
  );
}
