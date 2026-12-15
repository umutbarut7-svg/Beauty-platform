import { useState } from "react";
import { View } from "react-native";
import {
  businessGrowth as growth,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text } from "./ui";
import { ActionButton } from "./ActionButton";
import { ServiceShare } from "./ServiceShare";
export function ShareChooser({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [services, setServices] =
    useState<Awaited<ReturnType<typeof growth.readShareCandidates>>>();
  const [serviceId, select] = useState("");
  const origin = process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN;
  if (!origin) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text accessibilityRole="header">
        Sosyal medya için randevu bağlantısı
      </Text>
      <ActionButton
        title={
          services ? "Hizmetleri yenile" : "Paylaşılabilir hizmetleri getir"
        }
        disabled={busy}
        onPress={() =>
          void run(async () => {
            select("");
            setServices(undefined);
            setServices(await growth.readShareCandidates(api, businessId));
          })
        }
      />
      {services && !services.length && (
        <Text>Paylaşılabilir hizmet bulunamadı.</Text>
      )}
      {services?.map((s) => (
        <ActionButton
          key={s.id}
          disabled={busy}
          title={(s.id === serviceId ? "✓ " : "") + s.name}
          onPress={() => select(s.id)}
        />
      ))}
      {!!serviceId && (
        <ServiceShare
          key={serviceId}
          api={api}
          busy={busy}
          run={run}
          origin={origin}
          target={{ businessId, serviceId }}
        />
      )}
    </View>
  );
}
