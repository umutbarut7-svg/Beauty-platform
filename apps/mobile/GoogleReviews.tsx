import { ActionButton } from "./ActionButton";
import { TextInput, View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import { GoogleBookingEligibility } from "./GoogleBookingEligibility";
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

  const [photos, setPhotos] = useState<
    Awaited<ReturnType<typeof provider.readGooglePhotos>> & {
      locationId: string;
    }
  >();
  const currentPhotos = locations.find(({ id }) => photos?.locationId === id)
    ? photos
    : undefined;

  async function loadPhotos(locationId: string, cursor?: string) {
    const next = await provider.readGooglePhotos(
      api,
      businessId,
      accountId,
      locationId,
      cursor,
    );
    setPhotos({ ...next, locationId });
  }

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
    <ActionButton title={name} disabled={busy} onPress={() => void run(fn)} />
  );
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">
        Google İşletme Profili fotoğraf envanteri
      </Text>
      {locations.map(({ id, name }) => (
        <View key={id}>
          {action(name + " fotoğraf kayıtlarını getir", () => loadPhotos(id))}
          <GoogleBookingEligibility
            api={api}
            businessId={businessId}
            accountId={accountId}
            locationId={id}
            locationName={name}
            busy={busy}
            run={run}
          />
        </View>
      ))}
      {currentPhotos && (
        <>
          <Text>
            {locations.find(({ id }) => currentPhotos.locationId === id)?.name}
          </Text>
          {currentPhotos.items.length === 0 && (
            <Text>Bu sayfada işletmeye ait fotoğraf kaydı bulunamadı.</Text>
          )}
          {currentPhotos.items.map(({ id, category }) => (
            <Text key={id}>
              {provider.googlePhotoCategoryLabel(category)} · {id}
            </Text>
          ))}
          {currentPhotos.nextPageToken &&
            action("Sonraki fotoğraf kayıtları", () =>
              loadPhotos(
                currentPhotos.locationId,
                currentPhotos.nextPageToken ?? undefined,
              ),
            )}
        </>
      )}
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
