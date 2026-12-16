import { useState, type ReactNode } from "react";
import { Image, View } from "react-native";
import { useOrzellPalette } from "./ui";
import { coverHeight } from "./published-cover";

// All source URLs are already validated by the public storefront parser.
// A failed or withdrawn URL never gets replaced by a stock photograph.
export function PublishedCover({
  uri,
  name,
  ratio = 1.85,
  thumbnail = false,
  fallback = null,
}: {
  uri?: string;
  name: string;
  ratio?: number;
  thumbnail?: boolean;
  fallback?: ReactNode;
}) {
  const p = useOrzellPalette();
  const [failed, fail] = useState<string>();
  const [width, measure] = useState(320);
  if (!uri || uri === failed) return <>{fallback}</>;
  return (
    <View
      onLayout={(event) => {
        const value = event.nativeEvent.layout.width;
        if (value > 0) measure(value);
      }}
      style={{
        width: thumbnail ? 74 : "100%",
        height: thumbnail ? 74 : coverHeight(width, ratio),
        borderRadius: thumbnail ? 12 : 16,
        overflow: "hidden",
        backgroundColor: p.field,
        borderWidth: 1,
        borderColor: p.border,
      }}
    >
      <Image
        key={uri}
        source={{ uri }}
        accessibilityLabel={name}
        accessibilityIgnoresInvertColors
        resizeMode="cover"
        onError={() => fail(uri)}
        style={{ width: "100%", height: "100%" }}
      />
    </View>
  );
}
