import { useRef, useState } from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import { storefront } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

type Props = {
  point: NonNullable<storefront.Storefront["point"]>;
  businessId: string;
  busy: boolean;
};

// A new location must never inherit the previous business's expanded choice.
export function Directions({ point, businessId, busy }: Props) {
  const google = storefront.directions(point);
  if (!google) return null;
  const apple =
    Platform.OS === "ios" ? storefront.directions(point, "apple") : null;
  return (
    <Destination
      key={JSON.stringify([businessId, google])}
      busy={busy}
      apple={apple}
      google={google}
    />
  );
}

function Destination({
  google,
  apple,
  busy,
}: {
  google: string;
  apple: string | null;
  busy: boolean;
}) {
  const p = useOrzellPalette();
  const [expanded, toggle] = useState(false);
  const [failed, fail] = useState(false);
  const opening = useRef(false);
  const [pending, setPending] = useState<string | null>(null);
  const [selected, select] = useState<string | null>(null);
  const lastSuccess = useRef(-Infinity);
  const disabled = busy || pending !== null;
  async function open(url: string) {
    if (
      opening.current ||
      busy ||
      performance.now() - lastSuccess.current < 500
    )
      return;
    opening.current = true;
    setPending(url);
    fail(false);
    try {
      await Linking.openURL(url);
      lastSuccess.current = performance.now();
      select(url);
    } catch {
      fail(true);
    } finally {
      opening.current = false;
      setPending(null);
    }
  }
  function button(label: string, url: string | null) {
    const chosen = !!apple && !!url && selected === url;
    const loading = !!url && pending === url;
    return (
      <Pressable
        accessibilityRole={url ? "link" : "button"}
        accessibilityLabel={
          url && label === "Yol tarifi"
            ? "Google Haritalar’da yol tarifi"
            : label
        }
        disabled={disabled}
        accessibilityState={
          url
            ? { disabled, busy: loading, selected: chosen }
            : { disabled, expanded }
        }
        onPress={() => {
          if (disabled || opening.current) return;
          if (url) void open(url);
          else {
            fail(false);
            toggle((value) => !value);
          }
        }}
        style={{
          minHeight: 44,
          maxWidth: "100%",
          paddingHorizontal: 10,
          paddingVertical: 6,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: 14,
          backgroundColor: chosen ? p.primary : p.raised,
          opacity: disabled && !loading ? 0.65 : 1,
          flexDirection: "row",
          gap: 5,
        }}
      >
        {label === "Yol tarifi" && <StudioIcon name="discover" size={16} />}
        <Text
          style={{
            color: chosen ? "#ffffff" : p.lavender,
            fontSize: 14,
            fontWeight: "600",
            flexShrink: 1,
            textAlign: "center",
          }}
        >
          {loading ? "Açılıyor…" : label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={{ maxWidth: "100%", gap: 6, justifyContent: "center" }}>
      {button("Yol tarifi", apple ? null : google)}
      {apple && expanded && (
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          {button("Apple Haritalar", apple)}
          {button("Google Haritalar", google)}
        </View>
      )}
      {failed && (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ fontSize: 13, color: p.muted }}
        >
          Yol tarifi açılamadı.{" "}
          {apple ? "Diğer uygulamayı seçebilirsin." : "Tekrar deneyebilirsin."}
        </Text>
      )}
    </View>
  );
}
