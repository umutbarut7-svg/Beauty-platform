import { useEffect, useState } from "react";
import { Linking, Platform, Pressable, View } from "react-native";
import type { MvpApiClient, OrzellShareTarget } from "@beauty-platform/types";
import {
  browserServiceLink,
  nativeServiceTarget,
  subscribeServiceLinks,
  type IncomingServiceLink,
} from "./incoming-links";
import { prepareServiceShare } from "./service-share";
import { AppText, useOrzellPalette } from "./ui";

type NativeBooking = (target: OrzellShareTarget) => Promise<boolean>;

export function IncomingService({
  api,
  canOpenNative,
  busy,
  onOpenNative,
}: {
  api: MvpApiClient;
  canOpenNative: boolean;
  busy: boolean;
  onOpenNative: NativeBooking;
}) {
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
      canOpenNative={canOpenNative}
      busy={busy}
      onOpenNative={onOpenNative}
      dismiss={() => setLink((current) => (current === link ? null : current))}
    />
  );
}

function Preview({
  api,
  origin,
  link,
  canOpenNative,
  busy,
  onOpenNative,
  dismiss,
}: {
  api: MvpApiClient;
  origin: string;
  link: IncomingServiceLink;
  canOpenNative: boolean;
  busy: boolean;
  onOpenNative: NativeBooking;
  dismiss: () => void;
}) {
  const palette = useOrzellPalette();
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
  const nativeTarget =
    canOpenNative && draft ? nativeServiceTarget(link, draft.published) : null;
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
          {nativeTarget && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => {
                void onOpenNative(nativeTarget).then((opened) => {
                  if (opened) dismiss();
                  else
                    setMessage(
                      "Bağlantıdaki randevu seçeneği uygulamada açılamadı.",
                    );
                });
              }}
            >
              <AppText>Randevu seçeneklerini uygulamada aç</AppText>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="link"
            disabled={busy}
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
      <Pressable accessibilityRole="button" disabled={busy} onPress={dismiss}>
        <AppText>Paylaşımı kapat</AppText>
      </Pressable>
    </View>
  );
}
