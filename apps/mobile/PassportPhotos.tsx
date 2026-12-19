import { AppState, Image, View, Pressable, StyleSheet } from "react-native";
import { AppText as Text, useOrzellPalette, createThemedStyles } from "./ui";
import { useEffect, useMemo, useState } from "react";
import {
  passportGallery,
  passportPhotoNotice,
  photoSlotLabels,
  type PassportGalleryState,
  type MvpApiClient,
} from "@beauty-platform/types";
import { StudioIcon } from "./StudioIcon";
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
  // An explicit measured height also works on older WebEngines where CSS
  // aspect-ratio can collapse private photo slots to a single border.
  const [pairWidth, setPairWidth] = useState(272);
  const frameHeight = Math.max(96, Math.min(220, (pairWidth - 8) / 2));
  const free = (["BEFORE", "AFTER"] as const).filter(
    (side) => !frames.some((x) => x.side === side),
  );
  const p = useOrzellPalette();
  const styles = useStyles();
  const candidate = frames.find((frame) => frame.side === null);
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
          padding: 7,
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
        <View
          style={styles.pair}
          onLayout={(event) => {
            const width = event.nativeEvent.layout.width;
            if (width > 0) setPairWidth(width);
          }}
        >
          {(["BEFORE", "AFTER"] as const).map((side) => {
            const frame = frames.find((item) => item.side === side);
            return (
              <View key={side} style={styles.slot}>
                <View style={[styles.frame, { height: frameHeight }]}>
                  {frame ? (
                    <Image
                      source={{ uri: frame.uri }}
                      accessibilityLabel={photoSlotLabels[side]}
                      resizeMode="contain"
                      style={styles.image}
                    />
                  ) : (
                    <View style={styles.placeholder}>
                      <StudioIcon name="passport" size={22} />
                      <Text style={styles.muted}>
                        {busy
                          ? "Kontrol"
                          : message
                            ? "Görsel yok"
                            : "Bağlı değil"}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.slotLabel}>{photoSlotLabels[side]}</Text>
                {frame && (
                  <>
                    <Text style={styles.muted}>
                      İzin sonu ·{" "}
                      {new Date(frame.expiresAt).toLocaleString("tr-TR")}
                    </Text>
                    {button(
                      photoSlotLabels[side] + " bağlantısını kaldır",
                      () => void gallery.load({ photo: frame, side: null }),
                    )}
                  </>
                )}
              </View>
            );
          })}
        </View>
        {candidate && (
          <View style={styles.candidate}>
            <Text style={styles.slotLabel}>Seçilen fotoğraf · Önizleme</Text>
            <Image
              source={{ uri: candidate.uri }}
              accessibilityLabel="Seçilen fotoğraf önizlemesi"
              resizeMode="contain"
              style={styles.candidateImage}
            />
            <Text style={styles.muted}>
              İzin sonu ·{" "}
              {new Date(candidate.expiresAt).toLocaleString("tr-TR")}
            </Text>
            <Text>{passportPhotoNotice}</Text>
            {free.map((side) =>
              button(
                photoSlotLabels[side] + " olarak bağla",
                () => void gallery.load({ photo: candidate, side }),
              ),
            )}
          </View>
        )}
        {free.length > 0 && choices.length > 0 && (
          <Text accessibilityRole="header" style={styles.slotLabel}>
            İzinli fotoğraflarından seç
          </Text>
        )}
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

const useStyles = createThemedStyles((p) =>
  StyleSheet.create({
    pair: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
    slot: { flex: 1, minWidth: 0, gap: 6 },
    frame: {
      borderRadius: 12,
      overflow: "hidden",
      backgroundColor: p.field,
      borderWidth: 1,
      borderColor: p.border,
    },
    image: { width: "100%", height: "100%" },
    placeholder: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      padding: 4,
      gap: 4,
    },
    slotLabel: { fontWeight: "600", fontSize: 13, textAlign: "center" },
    muted: {
      fontSize: 12,
      lineHeight: 17,
      color: p.muted,
      textAlign: "center",
    },
    candidate: {
      gap: 8,
      backgroundColor: p.field,
      borderRadius: 14,
      padding: 10,
    },
    candidateImage: {
      width: "100%",
      height: 220,
      borderRadius: 12,
    },
  }),
);
