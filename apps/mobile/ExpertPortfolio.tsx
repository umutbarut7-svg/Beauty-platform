import { useEffect, useRef, useState } from "react";
import { Image, Linking, Pressable, View } from "react-native";
import { portfolio } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { PublishedPortrait } from "./PublishedPortrait";
import { StudioIcon } from "./StudioIcon";
export function ExpertPortfolio({
  links,
  name,
  initiallyOpen = false,
  onChoose,
  busy = false,
  portraitUrl,
  refresh,
}: {
  links?: string[];
  name: string;
  initiallyOpen?: boolean;
  onChoose?: () => void;
  busy?: boolean;
  portraitUrl?: string;
  refresh?: () => Promise<string[] | undefined>;
}) {
  const colors = useOrzellPalette();
  const [open, setOpen] = useState(initiallyOpen && !refresh);
  const [gridWidth, setGridWidth] = useState(0);
  const [failed, setFailed] = useState(false);
  const [missing, markMissing] = useState<string[]>([]);
  const [confirmed, setConfirmed] =
    useState<ReturnType<typeof portfolio.samples>>();
  const [checking, setChecking] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const epoch = useRef(0);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  const photoHeight =
    gridWidth >= 282
      ? Math.round(((gridWidth - 8) / 2 - 14) * 1.25)
      : Math.max(130, Math.round((gridWidth - 14) * 1.25));
  const samples = portfolio.samples(links);
  const visible = refresh ? (confirmed ?? []) : samples;
  if (!samples.length) return null;
  async function toggle() {
    const id = ++epoch.current;
    setOpen(!open);
    setConfirmed(undefined);
    setChecking(false);
    setReadFailed(false);
    if (open || !refresh) return;
    setChecking(true);
    try {
      const current = await refresh();
      if (id === epoch.current) setConfirmed(portfolio.samples(current));
    } catch {
      if (id === epoch.current) setReadFailed(true);
    } finally {
      if (id === epoch.current) setChecking(false);
    }
  }
  return (
    <View
      style={{
        gap: 10,
        borderRadius: 18,
        borderColor: colors.border,
        borderWidth: 1,
        padding: 10,
        backgroundColor: colors.field,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => void toggle()}
        style={{
          minHeight: 44,
          alignItems: "center",
          flexDirection: "row",
          gap: 10,
        }}
      >
        <PublishedPortrait name={name} url={portraitUrl} size={60} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontWeight: "700" }}>{name}</Text>
          <Text style={{ color: colors.lavender }}>
            Portföy · {samples.length} çalışma
          </Text>
        </View>
        <Text style={{ color: colors.lavender, fontSize: 22 }}>
          {open ? "−" : "+"}
        </Text>
      </Pressable>
      {onChoose && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={name + " ile rezervasyona devam et"}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={onChoose}
          style={{
            minHeight: 44,
            borderRadius: 12,
            backgroundColor: colors.raised,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            opacity: busy ? 0.55 : 1,
          }}
        >
          <StudioIcon name="bookings" size={16} />
          <Text
            style={{ marginLeft: 7, fontWeight: "600", color: colors.lavender }}
          >
            Uzmanı seç ›
          </Text>
        </Pressable>
      )}
      {open && checking && (
        <Text style={{ color: colors.muted }}>
          Yayın izni kontrol ediliyor…
        </Text>
      )}
      {open && readFailed && (
        <Text accessibilityRole="alert">
          Yayın izni doğrulanamadı. Kapatıp yeniden aç.
        </Text>
      )}
      {open && confirmed?.length === 0 && (
        <Text style={{ color: colors.muted }}>
          Güncel yayınlı portföy bulunmuyor.
        </Text>
      )}
      {open && visible.length > 0 && (
        <View
          onLayout={(event) => {
            const width = event.nativeEvent.layout.width;
            if (width > 0) setGridWidth(width);
          }}
          style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
        >
          {visible.map(({ url, kind }, i) => (
            <Pressable
              key={url}
              accessibilityRole="link"
              accessibilityLabel={name + " · " + kind + " aç"}
              onPress={() => {
                setFailed(false);
                void Linking.openURL(url).catch(() => setFailed(true));
              }}
              style={{
                width: gridWidth >= 282 ? (gridWidth - 8) / 2 : "100%",
                padding: 7,
                gap: 6,
                borderRadius: 14,
                backgroundColor: colors.raised,
                justifyContent: "center",
                minHeight: 52,
              }}
            >
              {kind === "Fotoğraf" &&
                (missing.includes(url) ? (
                  <View
                    style={{
                      width: "100%",
                      height: photoHeight,
                      borderRadius: 12,
                      backgroundColor: colors.field,
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 7,
                      padding: 8,
                    }}
                  >
                    <StudioIcon name="passport" size={24} />
                    <Text
                      style={{
                        color: colors.muted,
                        fontSize: 13,
                        textAlign: "center",
                      }}
                    >
                      Önizleme açılamadı
                    </Text>
                  </View>
                ) : (
                  <Image
                    source={{ uri: url }}
                    accessibilityLabel={name + " çalışma " + (i + 1)}
                    onError={() =>
                      markMissing((previous) =>
                        previous.includes(url) ? previous : [...previous, url],
                      )
                    }
                    resizeMode="cover"
                    style={{
                      width: "100%",
                      height: photoHeight,
                      borderRadius: 12,
                    }}
                  />
                ))}
              <Text style={{ color: colors.lavender }}>
                {kind === "Fotoğraf" ? "Fotoğrafı aç" : kind} ›
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {open && failed && <Text>Bağlantı açılamadı.</Text>}
    </View>
  );
}
