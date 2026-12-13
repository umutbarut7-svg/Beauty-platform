import { Button, TextInput, View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import {
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  accountId: string;
  locations: { id: string; name: string }[];
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

export function GoogleReviews({
  api,
  businessId,
  accountId,
  locations,
  busy,
  run,
}: Props) {
  const [page, setPage] = useState<
    Awaited<ReturnType<typeof provider.readGoogleReviews>> & {
      locationId: string;
    }
  >();
  const [draft, setDraft] = useState<{ reviewId: string; text: string }>();
  const current = locations.find(({ id }) => page?.locationId === id)
    ? page
    : undefined;

  async function load(locationId: string, cursor?: string) {
    setDraft(undefined);
    const next = await provider.readGoogleReviews(
      api,
      businessId,
      accountId,
      locationId,
      cursor,
    );
    setPage({ ...next, locationId });
  }

  async function suggest(locationId: string, reviewId: string) {
    setDraft(undefined);
    const text = await provider.createGoogleReviewReplyDraft(
      api,
      businessId,
      accountId,
      locationId,
      reviewId,
    );
    setDraft({ reviewId, text });
  }
  const action = (name: string, fn: () => Promise<void>) => (
    <Button title={name} disabled={busy} onPress={() => void run(fn)} />
  );
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Google değerlendirmeleri</Text>
      {locations.map(({ id, name }) => (
        <View key={id}>
          {action(name + " değerlendirmelerini getir", () => load(id))}
        </View>
      ))}
      {current && (
        <>
          <Text>
            {locations.find(({ id }) => current.locationId === id)?.name}
          </Text>
          {current.items.length === 0 && <Text>Değerlendirme bulunamadı.</Text>}
          {current.items.map(({ id, starRating, comment, replied }) => (
            <View key={id}>
              <Text>
                {starRating}/5{replied ? " · Yanıtlandı" : ""}
              </Text>
              {!!comment && <Text>{comment}</Text>}
              {!replied &&
                action("Yanıt önerisi oluştur", () =>
                  suggest(current.locationId, id),
                )}
              {draft?.reviewId === id && (
                <>
                  <Text>Geçici yanıt önerisi</Text>
                  <TextInput
                    accessibilityLabel="Geçici yanıt önerisi"
                    multiline
                    value={draft.text}
                    onChangeText={(text) => setDraft({ reviewId: id, text })}
                  />
                </>
              )}
            </View>
          ))}
          {current.nextPageToken &&
            action("Sonraki değerlendirmeler", () =>
              load(current.locationId, current.nextPageToken ?? undefined),
            )}
        </>
      )}
    </View>
  );
}
