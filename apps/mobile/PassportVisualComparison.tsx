import { useEffect, useRef, useState } from "react";
import { AppState, Image, Pressable, View } from "react-native";
import type {
  MvpApiClient,
  MvpVisualSession,
  VisualArea,
} from "@beauty-platform/types";
import { comparisonPair, comparisonFrames } from "./visual-comparison";
import { visibleVisualReport, type ReportPreview } from "./visual-report-view";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

const labels = { HAIR: "Saç", SKIN: "Cilt", NAIL: "Tırnak" } as const;
type Frames = NonNullable<ReturnType<typeof comparisonFrames>>;
export function PassportVisualComparison({
  api,
  initialArea = "HAIR",
  onConsultation,
  navigationBusy = false,
}: {
  api: MvpApiClient;
  initialArea?: VisualArea;
  onConsultation?: (area: VisualArea) => void;
  navigationBusy?: boolean;
}) {
  const p = useOrzellPalette();
  const [area, setArea] = useState<VisualArea>(initialArea);
  const [frames, setFrames] = useState<Frames>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  const lock = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function close() {
    epoch.current++;
    lock.current = false;
    clearTimeout(timer.current);
    setFrames(undefined);
    setBusy(false);
    setMessage("");
  }
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") close();
    });
    return () => {
      sub.remove();
      epoch.current++;
      clearTimeout(timer.current);
    };
  }, []);
  async function compare() {
    if (
      lock.current ||
      (AppState.currentState && AppState.currentState !== "active")
    )
      return;
    close();
    lock.current = true;
    const id = epoch.current;
    setBusy(true);
    const query = "?area=" + area;
    try {
      // Explicit private read only: no model invocation, mutation, or background preview.
      const raw = await api.request<unknown>(
        "/mvp/v1/visual/comparison" + query,
      );
      if (id !== epoch.current) return;
      const pair = comparisonPair(raw, area);
      if (!pair) {
        setMessage(
          "Aynı alana ait iki farklı, doğrulanmış ve erişilebilir fotoğraf henüz yok.",
        );
        return;
      }
      const path = (sessionId: string) =>
        "/mvp/v1/visual/sessions/" + encodeURIComponent(sessionId);
      const sessions = await Promise.all(
        pair.map((row) =>
          api.request<MvpVisualSession>(path(row.sessionId) + query),
        ),
      );
      if (id !== epoch.current) return;
      // Reject an unexpected session even before asking for a private preview.
      if (
        sessions.some(
          (session, i) =>
            session.id !== pair[i]!.sessionId ||
            session.area !== area ||
            session.status !== "PLAN" ||
            session.attempts !== pair[i]!.attempts ||
            !visibleVisualReport(session, Date.now(), area),
        )
      )
        throw Error("PAIR_UNAVAILABLE");
      const previews = await Promise.all(
        pair.map((row) =>
          api.request<ReportPreview>(path(row.sessionId) + "/preview" + query),
        ),
      );
      if (id !== epoch.current) return;
      const valid = comparisonFrames(pair, sessions, previews, area);
      if (!valid) throw Error("PAIR_UNAVAILABLE");
      setFrames(valid);
      timer.current = setTimeout(
        () => {
          if (id === epoch.current) close();
        },
        Math.max(
          0,
          Math.min(30000, ...valid.map((x) => x.expiresAt - Date.now())),
        ),
      );
    } catch {
      if (id === epoch.current) {
        setFrames(undefined);
        setMessage(
          "İki fotoğrafın erişimi doğrulanamadı. Hiçbiri gösterilmedi.",
        );
      }
    } finally {
      if (id === epoch.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <View
      style={{
        backgroundColor: p.surface,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: p.border,
        padding: 14,
      }}
    >
      <View
        style={{ flexDirection: "row", alignItems: "center", marginBottom: 10 }}
      >
        <StudioIcon name="passport" size={20} />
        <Text
          accessibilityRole="header"
          style={{ marginLeft: 8, fontSize: 18, fontWeight: "700" }}
        >
          Görsel gelişimim
        </Text>
      </View>
      <View style={{ flexDirection: "row", marginBottom: 8 }}>
        {(["HAIR", "SKIN", "NAIL"] as const).map((key) => (
          <Pressable
            key={key}
            accessibilityRole="button"
            accessibilityLabel={labels[key] + " karşılaştırması"}
            accessibilityState={{ selected: area === key }}
            onPress={() => {
              if (area !== key) {
                close();
                setArea(key);
              }
            }}
            style={{
              flex: 1,
              borderRadius: 12,
              marginRight: key === "NAIL" ? 0 : 4,
              minHeight: 44,
              justifyContent: "center",
              alignItems: "center",
              backgroundColor: area === key ? p.raised : p.field,
            }}
          >
            <Text
              style={{
                fontWeight: "600",
                color: area === key ? p.lavender : p.muted,
              }}
            >
              {labels[key]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text
        style={{
          fontSize: 13,
          lineHeight: 19,
          color: p.muted,
          marginBottom: 8,
        }}
      >
        Son iki farklı uygun kaydı karşılaştır. Tarihler fotoğrafın sisteme
        kaydedildiği zamanı gösterir; sonuç ölçümü veya işlem etkisi değildir.
      </Text>
      {frames && (
        <View style={{ flexDirection: "row", marginBottom: 8 }}>
          {frames.map((frame, i) => (
            <View key={i} style={{ flex: 1, marginRight: i === 0 ? 6 : 0 }}>
              <Text
                style={{ fontWeight: "600", fontSize: 13, marginBottom: 4 }}
              >
                {i === 0 ? "Önce" : "Sonra"}
              </Text>
              <Image
                source={{ uri: frame.uri }}
                accessibilityLabel={
                  i === 0
                    ? "Daha önce kaydedilen özel fotoğraf"
                    : "Daha sonra kaydedilen özel fotoğraf"
                }
                onError={close}
                resizeMode="contain"
                style={{
                  height: 176,
                  borderRadius: 12,
                  backgroundColor: p.field,
                  width: "100%",
                }}
              />
              <Text style={{ fontSize: 12, color: p.muted, marginTop: 4 }}>
                {new Date(frame.storedAt).toLocaleString("tr-TR")}
              </Text>
            </View>
          ))}
        </View>
      )}
      {message && (
        <Text
          accessibilityRole="alert"
          style={{ marginBottom: 8, color: p.muted }}
        >
          {message}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => (frames ? close() : void compare())}
        style={{
          minHeight: 46,
          borderRadius: 13,
          justifyContent: "center",
          alignItems: "center",
          backgroundColor: p.raised,
        }}
      >
        <Text style={{ fontWeight: "600", color: p.lavender }}>
          {busy
            ? "İzinler doğrulanıyor…"
            : frames
              ? "Fotoğrafları gizle"
              : "İki özel fotoğrafı aç"}
        </Text>
      </Pressable>
      {onConsultation && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            labels[area] + " hedef görünüm ve danışmanlık panelini aç"
          }
          accessibilityState={{ disabled: busy || navigationBusy }}
          disabled={busy || navigationBusy}
          onPress={() => {
            close();
            onConsultation(area);
          }}
          style={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            marginTop: 8,
          }}
        >
          <StudioIcon name="spark" size={17} />
          <Text style={{ color: p.lavender, fontWeight: "600", flex: 1 }}>
            Hedef görünüm ve danışmanlıklarım
          </Text>
          <Text style={{ color: p.muted }}>›</Text>
        </Pressable>
      )}
    </View>
  );
}
