import { AppState, Image, View, Pressable } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";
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
  const p = useOrzellPalette();
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") gallery.close();
    });
    if (AppState.currentState && AppState.currentState !== "active")
      gallery.close();
    else void gallery.load();
    return () => {
      sub.remove();
      gallery.dispose();
    };
  }, [gallery]);
  function button(label: string, action: () => void) {
    return (
      <Pressable
        key={label}
        accessibilityRole="button"
        disabled={busy}
        onPress={action}
        style={{
          padding: 10,
          borderRadius: 14,
          minHeight: 44,
          backgroundColor: p.raised,
          justifyContent: "center",
        }}
      >
        <Text
          style={{ color: p.lavender, textAlign: "center", fontWeight: "600" }}
        >
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessibilityRole="button"
        onPress={gallery.close}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text style={{ color: p.lavender, fontWeight: "600" }}>
          Fotoğrafları gizle
        </Text>
      </Pressable>
      <>
        {message && <Text accessibilityRole="alert">{message}</Text>}
        {busy && <Text>Kontrol ediliyor…</Text>}
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {frames.map((f) => (
            <View
              key={f.id}
              style={{ flexGrow: 1, flexBasis: "45%", minWidth: 110, gap: 6 }}
            >
              <Text style={{ fontWeight: "600" }}>
                {f.side ? photoSlotLabels[f.side] : "Önizleme"}
              </Text>
              <Image
                source={{ uri: f.uri }}
                accessibilityLabel={
                  f.side ? photoSlotLabels[f.side] : "Önizleme"
                }
                resizeMode="contain"
                style={{
                  width: "100%",
                  aspectRatio: 0.9,
                  borderRadius: 14,
                  backgroundColor: p.field,
                }}
              />
              <Text style={{ fontSize: 12, color: p.muted }}>
                İzin sonu · {new Date(f.expiresAt).toLocaleString("tr-TR")}
              </Text>
              {f.side ? (
                button(
                  "Bağlantıyı kaldır",
                  () => void gallery.load({ photo: f, side: null }),
                )
              ) : (
                <>
                  <Text>{passportPhotoNotice}</Text>
                  {free.map((side) =>
                    button(
                      photoSlotLabels[side] + " olarak bağla",
                      () => void gallery.load({ photo: f, side }),
                    ),
                  )}
                </>
              )}
            </View>
          ))}
        </View>
        {free.length > 0 &&
          choices.map((x, i) =>
            button(
              i +
                1 +
                ". fotoğrafı göster · " +
                new Date(x.createdAt).toLocaleString("tr-TR"),
              () => void gallery.choose(x.id),
            ),
          )}
        {button("Yenile", () => void gallery.load())}
      </>
    </View>
  );
}
