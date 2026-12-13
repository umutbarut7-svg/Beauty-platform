"use client";

import { useState } from "react";
import { googlePlaces, type MvpApiClient } from "@beauty-platform/types";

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
    <section aria-label="Google Maps">
      <h4>Google Maps</h4>
      <button
        type="button"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            setMapsUrl("");
            setMapsUrl(
              (await googlePlaces.verifyGooglePlace(api, businessId)).mapsUrl,
            );
          })
        }
      >
        Pilot konumunu doğrula
      </button>
      {mapsUrl && (
        <a href={mapsUrl} target="_blank" rel="noopener noreferrer">
          Google Maps’te aç
        </a>
      )}
    </section>
  );
}
