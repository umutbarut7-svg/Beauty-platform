"use client";
import { useState } from "react";
import {
  providerConnections as provider,
  type MvpApiClient,
} from "@beauty-platform/types";

export function GoogleBookingEligibility({
  api,
  businessId,
  accountId,
  locationId,
  locationName,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  accountId: string;
  locationId: string;
  locationName: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [eligibility, setEligibility] =
    useState<
      Awaited<ReturnType<typeof provider.readGoogleBookingEligibility>>
    >();
  const check = () =>
    run(async () => {
      setEligibility(undefined);
      setEligibility(
        await provider.readGoogleBookingEligibility(
          api,
          businessId,
          accountId,
          locationId,
        ),
      );
    });
  return (
    <>
      <button type="button" disabled={busy} onClick={() => void check()}>
        {locationName} · Google rezervasyon bağlantısı uygunluğu
      </button>
      {eligibility && (
        <p role="status">
          {eligibility.appointment || eligibility.onlineAppointment
            ? [
                "Bu konum için desteklenen bağlantılar",
                ...(eligibility.appointment ? ["Randevu"] : []),
                ...(eligibility.onlineAppointment ? ["Çevrimiçi randevu"] : []),
              ].join(" · ")
            : "Google bu konum için randevu bağlantısı türü döndürmedi."}
        </p>
      )}
    </>
  );
}
