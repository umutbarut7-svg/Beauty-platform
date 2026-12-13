"use client";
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
  const action = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  return (
    <section aria-label="Google değerlendirmeleri">
      <h3>Google değerlendirmeleri</h3>
      {locations.map(({ id, name }) => (
        <div key={id}>
          {action(name + " değerlendirmelerini getir", () => load(id))}
        </div>
      ))}
      {current && (
        <>
          <p>{locations.find(({ id }) => current.locationId === id)?.name}</p>
          {current.items.length === 0 && <p>Değerlendirme bulunamadı.</p>}
          {current.items.map(({ id, starRating, comment, replied }) => (
            <article key={id}>
              <p>
                {starRating}/5{replied ? " · Yanıtlandı" : ""}
              </p>
              {!!comment && <p>{comment}</p>}
              {!replied &&
                action("Yanıt önerisi oluştur", () =>
                  suggest(current.locationId, id),
                )}
              {draft?.reviewId === id && (
                <label>
                  Geçici yanıt önerisi
                  <textarea
                    value={draft.text}
                    onChange={(event) =>
                      setDraft({ reviewId: id, text: event.target.value })
                    }
                  />
                </label>
              )}
            </article>
          ))}
          {current.nextPageToken &&
            action("Sonraki değerlendirmeler", () =>
              load(current.locationId, current.nextPageToken ?? undefined),
            )}
        </>
      )}
    </section>
  );
}
