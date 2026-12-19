import { useState } from "react";
import { Image, View } from "react-native";
import { portfolio } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function PublishedPortrait({
  name,
  url,
  size = 48,
}: {
  name: string;
  url?: string | null;
  size?: 48 | 60 | 64;
}) {
  const p = useOrzellPalette();
  const [failed, fail] = useState<string>();
  const photo = portfolio.sample(url);
  const src =
    photo?.kind === "Fotoğraf" && photo.url !== failed ? photo.url : undefined;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        marginRight: 8,
        backgroundColor: p.raised,
        borderColor: p.border,
        borderWidth: 1,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {src ? (
        <Image
          key={src}
          source={{ uri: src }}
          accessibilityLabel={name + " · yayınlı profil fotoğrafı"}
          resizeMode="cover"
          onError={() => fail(src)}
          style={{ width: "100%", height: "100%" }}
        />
      ) : (
        <Text
          accessible={false}
          style={{ fontWeight: "600", color: p.lavender, fontSize: 18 }}
        >
          {name.trim().slice(0, 1).toLocaleUpperCase("tr-TR")}
        </Text>
      )}
    </View>
  );
}
