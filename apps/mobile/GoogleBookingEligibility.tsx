import { ActionButton } from "./ActionButton";

import { AppText as Text } from "./ui";
import { useRef, useState } from "react";
import {
  businessGrowth,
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
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof businessGrowth.readShareCandidates>>>();
  const [selected, setSelected] = useState<{ id: string; name: string }>();
  const [receipt, setReceipt] = useState<string>();
  const attempt = useRef<string | undefined>(undefined);
  const [submitted, setSubmitted] = useState(false);
  const load = () =>
    run(async () => {
      setServices(await businessGrowth.readShareCandidates(api, businessId));
    });
  const approve = () =>
    run(async () => {
      if (!selected || attempt.current) return;
      attempt.current =
        "mobile-" + Date.now() + "-" + Math.random().toString(36).slice(2);
      setSubmitted(true);
      setReceipt(
        (
          await provider.createGoogleAppointmentLink(
            api,
            businessId,
            accountId,
            locationId,
            selected.id,
            attempt.current,
          )
        ).linkId,
      );
    });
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
      <ActionButton
        disabled={busy}
        onPress={() => void check()}
        title={locationName + " · Google rezervasyon bağlantısı uygunluğu"}
      />
      {eligibility && (
        <Text accessibilityLiveRegion="polite">
          {eligibility.appointment || eligibility.onlineAppointment
            ? [
                "Bu konum için desteklenen bağlantılar",
                ...(eligibility.appointment ? ["Randevu"] : []),
                ...(eligibility.onlineAppointment ? ["Çevrimiçi randevu"] : []),
              ].join(" · ")
            : "Google bu konum için randevu bağlantısı türü döndürmedi."}
        </Text>
      )}
      {eligibility?.appointment && eligibility.appointmentLinkPilotEnabled && (
        <>
          {!services && (
            <ActionButton
              title="Randevu bağlantısı için hizmet seç"
              disabled={busy}
              onPress={() => void load()}
            />
          )}
          {services?.length === 0 && (
            <Text>Yayınlanmış rezervasyon hizmeti bulunamadı.</Text>
          )}
          {!submitted &&
            services?.map((item) => (
              <ActionButton
                key={item.id}
                title={item.name}
                disabled={busy}
                onPress={() => setSelected(item)}
              />
            ))}
          {selected && !submitted && (
            <>
              <Text>
                {selected.name} hizmetinin ORZELL rezervasyon bağlantısı{" "}
                {locationName} için Google’a gönderilecek.
              </Text>
              <ActionButton
                title="Pilot randevu bağlantısını onayla"
                disabled={busy}
                onPress={() => void approve()}
              />
            </>
          )}
          {receipt && (
            <Text accessibilityLiveRegion="polite">
              Google randevu bağlantısını oluşturdu. Kayıt {receipt}
            </Text>
          )}
          {submitted && !receipt && !busy && (
            <Text accessibilityLiveRegion="polite">
              Google sonucu doğrulanamadı. Yeniden göndermeden önce pilot
              kaydını kontrol edin.
            </Text>
          )}
        </>
      )}
    </>
  );
}
