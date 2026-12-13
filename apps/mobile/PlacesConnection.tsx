import { useState } from "react";
import { Button, Linking, View } from "react-native";
import { googlePlaces, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

export function PlacesConnection({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [mapsUrl, setMapsUrl] = useState("");
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Google Maps</Text>
      <Button
        title="Pilot konumunu doğrula"
        disabled={busy}
        onPress={() =>
          void run(async () => {
            setMapsUrl("");
            setMapsUrl(
              (await googlePlaces.verifyGooglePlace(api, businessId)).mapsUrl,
            );
          })
        }
      />
      {mapsUrl && (
        <Button
          title="Google Maps’te aç"
          disabled={busy}
          onPress={() => void run(() => Linking.openURL(mapsUrl))}
        />
      )}
    </View>
  );
}
