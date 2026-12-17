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
  async function open(url: string) {
    if (opening.current || busy) return;
    opening.current = true;
    fail(false);
    try {
      await Linking.openURL(url);
      toggle(false);
    } catch {
      fail(true);
    } finally {
      opening.current = false;
    }
  }
  function button(label: string, url: string | null) {
    return (
      <Pressable
        accessibilityRole={url ? "link" : "button"}
        accessibilityLabel={
          url && label === "Yol tarifi"
            ? "Google Haritalar’da yol tarifi"
            : label
        }
        disabled={busy}
        accessibilityState={
          url ? { disabled: busy } : { disabled: busy, expanded }
        }
        onPress={() => {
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
          backgroundColor: p.raised,
          flexDirection: "row",
          gap: 5,
        }}
      >
        {label === "Yol tarifi" && <StudioIcon name="discover" size={16} />}
        <Text
          style={{
            color: p.lavender,
            fontSize: 14,
            fontWeight: "600",
            flexShrink: 1,
            textAlign: "center",
          }}
        >
          {label}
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
          style={{ fontSize: 13, color: p.muted }}
        >
          Yol tarifi açılamadı.{" "}
          {apple ? "Diğer uygulamayı seçebilirsin." : "Tekrar deneyebilirsin."}
        </Text>
      )}
    </View>
  );
}
