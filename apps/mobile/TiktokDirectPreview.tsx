import { ActionButton } from "./ActionButton";
import { useState } from "react";
import { Linking, Switch, View } from "react-native";
import { AppText as Text } from "./ui";

type Props = {
  url: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onReview: (reviewed: boolean) => void;
};

export default function TiktokDirectPreview({
  url,
  busy,
  run,
  onReview,
}: Props) {
  const [opened, setOpened] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const reviewLabel = "Bu TikTok yayını için açılan videoyu inceledim";
  return (
    <View>
      <ActionButton
        title="Onaylanacak videoyu tarayıcıda aç"
        disabled={busy}
        onPress={() =>
          void run(async () => {
            setReviewed(false);
            onReview(false);
            await Linking.openURL(url);
            setOpened(true);
          })
        }
      />
      {opened && (
        <>
          <Text>{reviewLabel}</Text>
          <Switch
            disabled={busy}
            accessibilityLabel={reviewLabel}
            value={reviewed}
            onValueChange={(value) => {
              setReviewed(value);
              onReview(value);
            }}
          />
        </>
      )}
    </View>
  );
}
