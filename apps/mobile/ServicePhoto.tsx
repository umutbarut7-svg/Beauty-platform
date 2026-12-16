import { useState } from "react";
import { Image } from "react-native";
import { portfolio } from "@beauty-platform/types";
export function ServicePhoto({
  url,
  name,
}: {
  url?: string | null;
  name: string;
}) {
  const [failed, fail] = useState<string>();
  const photo = portfolio.sample(url);
  if (photo?.kind !== "Fotoğraf" || failed === photo.url) return null;
  return (
    <Image
      source={{ uri: photo.url }}
      resizeMode="cover"
      accessibilityLabel={name + " · hizmet fotoğrafı"}
      onError={() => fail(photo.url)}
      style={{ width: "100%", height: 100, borderRadius: 12, marginBottom: 8 }}
    />
  );
}
