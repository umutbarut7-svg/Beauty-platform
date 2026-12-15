import { useState } from "react";
import { Image, Linking, Pressable, ScrollView, View } from "react-native";
import { portfolio } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
export function ExpertPortfolio({
  links,
  name,
}: {
  links?: string[];
  name: string;
}) {
  const colors = useOrzellPalette();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const samples = portfolio.samples(links);
  if (!samples.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text style={{ color: colors.lavender }}>
          {name} · Portföy ({samples.length}) {open ? "−" : "+"}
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
