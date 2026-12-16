import { useEffect, useRef, useState } from "react";
import { Image, Pressable, View } from "react-native";
import {
  ApiError,
  type MvpApiClient,
  type MvpVisualSession,
} from "@beauty-platform/types";
import { reportPreviewUri, type ReportPreview } from "./visual-report-view";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

export function ReportPhoto({
  session,
  api,
  onDenied,
}: {
  session: MvpVisualSession;
  api: MvpApiClient;
  onDenied: () => void;
}) {
  const p = useOrzellPalette();
  const [photo, setPhoto] = useState<string>();
  const [status, setStatus] = useState<"closed" | "loading" | "failed">(
    "closed",
  );
  const epoch = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      epoch.current++;
      clearTimeout(timer.current);
    },
    [],
  );
  async function toggle() {
    const id = ++epoch.current;
    clearTimeout(timer.current);
    if (photo || status === "loading") {
      setPhoto(undefined);
      setStatus("closed");
      return;
    }
    setStatus("loading");
    try {
      const result = await api.request<ReportPreview>(
        "/mvp/v1/visual/sessions/" +
          encodeURIComponent(session.id) +
          "/preview" +
          (session.area === "HAIR" ? "" : "?area=" + session.area),
      );
      if (epoch.current !== id) return;
      const uri = reportPreviewUri(session, result);
      if (!uri) throw new Error();
      setPhoto(uri);
      setStatus("closed");
      timer.current = setTimeout(
        () => setPhoto(undefined),
        Math.min(30000, Date.parse(result.expiresAt) - Date.now()),
      );
    } catch (error) {
      if (epoch.current !== id) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        onDenied();
        return;
      }
      setStatus("failed");
    }
  }
  return (
    <View>
      {photo && (
        <Image
          source={{ uri: photo }}
          accessibilityLabel="Bu danışmanlığa ait özel fotoğraf"
          style={{
            height: 230,
            width: "100%",
            borderRadius: 18,
            backgroundColor: p.background,
          }}
          resizeMode="contain"
          onError={() => {
            setPhoto(undefined);
            setStatus("failed");
          }}
        />
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => void toggle()}
        style={{
          minHeight: 46,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: p.surface,
          borderRadius: 14,
          padding: 9,
        }}
      >
        <StudioIcon name="passport" size={18} />
        <Text
          style={{
            color: p.lavender,
            fontWeight: "600",
            marginLeft: 8,
            flexShrink: 1,
          }}
        >
          {photo
            ? "Fotoğrafımı gizle"
            : status === "loading"
              ? "Yüklemeyi iptal et"
              : "Fotoğrafımı göster"}
        </Text>
      </Pressable>
      {status === "failed" && (
        <Text accessibilityRole="alert">
          Fotoğraf açılamadı. Tekrar deneyebilirsin.
        </Text>
      )}
    </View>
  );
}
