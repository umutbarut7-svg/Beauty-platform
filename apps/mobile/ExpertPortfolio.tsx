import { useState } from "react";
import { Image, Linking, Pressable, ScrollView, View } from "react-native";
import { portfolio } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
export function ExpertPortfolio({
  links,
  name,
  initiallyOpen = false,
}: {
  links?: string[];
  name: string;
  initiallyOpen?: boolean;
}) {
  const colors = useOrzellPalette();
  const [open, setOpen] = useState(initiallyOpen);
  const [failed, setFailed] = useState(false);
  const samples = portfolio.samples(links);
  if (!samples.length) return null;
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
        onPress={() => setOpen(!open)}
        style={{
          minHeight: 44,
          alignItems: "center",
          flexDirection: "row",
          gap: 10,
        }}
      >
        <View
          style={{
            height: 42,
            width: 42,
            borderRadius: 21,
            backgroundColor: colors.raised,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: colors.lavender, fontSize: 18 }}>
            {name.trim().slice(0, 1).toLocaleUpperCase("tr")}
          </Text>
        </View>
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
      {open && (
        <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
          {samples.map(({ url, kind }, i) => (
            <Pressable
              key={url}
              accessibilityRole="link"
              onPress={() => {
                setFailed(false);
                void Linking.openURL(url).catch(() => setFailed(true));
              }}
              style={{
                padding: 8,
                gap: 6,
                borderRadius: 16,
                backgroundColor: colors.raised,
                justifyContent: "center",
                minHeight: 52,
              }}
            >
              {kind === "Fotoğraf" && (
                <Image
                  source={{ uri: url }}
                  accessibilityLabel={name + " çalışma " + (i + 1)}
                  style={{ height: 152, width: 128, borderRadius: 12 }}
                />
              )}
              <Text style={{ color: colors.lavender }}>
                {kind} · {i + 1} ↗
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      {open && failed && <Text>Bağlantı açılamadı.</Text>}
    </View>
  );
}
