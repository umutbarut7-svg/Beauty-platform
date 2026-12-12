import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import {
  browserServiceLink,
  subscribeServiceLinks,
  type IncomingServiceLink,
} from "./incoming-links";
import { prepareServiceShare } from "./service-share";
import { AppText, palette } from "./ui";

export function IncomingService({ api }: { api: MvpApiClient }) {
  const origin = process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN;
  const [link, setLink] = useState<IncomingServiceLink | null>(null);
  useEffect(() => {
    if (
      Platform.OS === "web" ||
      process.env.EXPO_PUBLIC_ORZELL_NATIVE_SERVICE_LINKS_ENABLED !== "true" ||
      process.env.EXPO_PUBLIC_ORZELL_EVERYWHERE_ENABLED !== "true" ||
      !origin
    )
      return;
    return subscribeServiceLinks(Linking, origin, setLink);
  }, [origin]);
  if (!link || !origin) return null;
  return (
    <Preview
      key={JSON.stringify(link)}
      api={api}
      origin={origin}
      link={link}
      dismiss={() => setLink(null)}
    />
  );
}

function Preview({
  api,
  origin,
  link,
  dismiss,
}: {
  api: MvpApiClient;
  origin: string;
  link: IncomingServiceLink;
  dismiss: () => void;
}) {
  const { target } = link;
  const [draft, setDraft] = useState<Awaited<
    ReturnType<typeof prepareServiceShare>
  > | null>(null);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void prepareServiceShare(api, origin, target).then(
      (value) => {
        if (active) setDraft(value);
      },
      () => {
        if (active) setMessage("Bu hizmet bağlantısı şu anda kullanılamıyor.");
      },
    );
    return () => {
      active = false;
    };
  }, [api, origin, target]);
  const service = draft?.published.service;
  const staff = target.professionalId
    ? draft?.published.professionals[0]
    : undefined;
  return (
    <View style={{ padding: 16, gap: 10, backgroundColor: palette.surface }}>
      {draft && service ? (
        <>
          <AppText accessibilityRole="header">
            {service.name} · {draft.published.business.name}
          </AppText>
          {staff && <AppText>{staff.displayName}</AppText>}
          <AppText>
            {staff?.price ?? service.price} {service.currency} ·{" "}
            {staff?.durationMinutes ?? service.durationMinutes} dakika
          </AppText>
          <Pressable
            accessibilityRole="link"
            onPress={() => {
              void Linking.openURL(browserServiceLink(origin, link)).catch(() =>
                setMessage("Tarayıcı açılamadı. Yeniden deneyin."),
              );
            }}
          >
            <AppText>Hizmeti tarayıcıda aç</AppText>
          </Pressable>
          {message && <AppText>{message}</AppText>}
        </>
      ) : (
        <AppText>{message || "Hizmet bilgileri yükleniyor…"}</AppText>
      )}
      <Pressable accessibilityRole="button" onPress={dismiss}>
        <AppText>Paylaşımı kapat</AppText>
      </Pressable>
    </View>
  );
}
