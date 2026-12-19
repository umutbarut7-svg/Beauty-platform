import { useState, type ReactNode } from "react";
import { Image } from "react-native";
import { portfolio } from "@beauty-platform/types";
export function ServicePhoto({
  url,
  name,
  thumbnail = false,
  fallback = null,
}: {
  url?: string | null;
  name: string;
  thumbnail?: boolean;
  fallback?: ReactNode;
}) {
  const [failed, fail] = useState<string>();
  const photo = portfolio.sample(url);
  if (photo?.kind !== "Fotoğraf" || failed === photo.url)
    return <>{fallback}</>;
  return (
    <Image
      source={{ uri: photo.url }}
      resizeMode="cover"
      accessibilityLabel={name + " · hizmet fotoğrafı"}
      onError={() => fail(photo.url)}
      style={
        thumbnail
          ? { width: 60, height: 60, borderRadius: 10, marginRight: 8 }
          : { width: "100%", height: 100, borderRadius: 12 }
      }
    />
  );
}
