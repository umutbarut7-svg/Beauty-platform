import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { demandNoticeClient, type DemandInbox } from "./demand-notices";

type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  onCheck: (id: string) => Promise<void>;
  onError: (error: unknown) => void;
};
export function DemandNotices(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return <Inbox key={props.authScopeKey} {...props} />;
}
function Inbox({ api, onCheck, onError }: Props) {
  const palette = useOrzellPalette();
  const [inbox, setInbox] = useState<DemandInbox | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const lock = useRef(false);
  useEffect(() => {
    generation.current += 1;
    lock.current = false;
    setInbox(null);
    setBusy(false);
    setFailed(false);
    return () => {
      generation.current += 1;
      lock.current = false;
    };
  }, [api]);
  async function action(
    work: (client: ReturnType<typeof demandNoticeClient>) => Promise<void>,
  ) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    const current = generation.current;
    const client = demandNoticeClient(api);
    try {
      await work(client);
      if (current !== generation.current) return;
      const value = await client.list();
      if (current === generation.current) setInbox(value);
    } catch (error) {
      if (current === generation.current) {
        setInbox(null);
        setFailed(true);
        onError(error);
      }
    } finally {
      if (current === generation.current) {
        lock.current = false;
        setBusy(false);
      }
    }
  }
  return (
    <View style={{ gap: 12, padding: 12 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        Talep bildirimlerim
      </Text>
      <Pressable
        style={{ minHeight: 48, justifyContent: "center" }}
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void action(async () => {})}
      >
        <Text style={{ color: palette.lavender }}>Bildirimleri yenile</Text>
      </Pressable>
      {busy && <Text>Bildirimler kontrol ediliyor.</Text>}
      {failed && <Text>Bildirimler doğrulanamadı. Yeniden kontrol edin.</Text>}
      {inbox && <Text>Okunmamış: {inbox.unreadCount}</Text>}
      {inbox?.items.length === 0 && <Text>Yeni talep bildirimi yok.</Text>}
      {inbox?.items.map((item) => (
        <View
          key={item.id}
          style={{ gap: 8, padding: 12, backgroundColor: palette.surface }}
        >
          <Text>
            {item.readAt === null ? "Yeni · " : ""}Talebinize uygun seçenek
            bulundu
          </Text>
          <Text>{new Date(item.createdAt).toLocaleString("tr-TR")}</Text>
          <Text>
            Güncel seçenekleri görmek için talebinizi tekrar kontrol edin.
          </Text>
          {item.readAt === null && (
            <Pressable
              style={{ minHeight: 48, justifyContent: "center" }}
              accessibilityRole="button"
              disabled={busy}
              onPress={() =>
                void action(async (client) => {
                  await client.read(item.id);
                })
              }
            >
              <Text style={{ color: palette.lavender }}>Okundu işaretle</Text>
            </Pressable>
          )}
          <Pressable
            style={{ minHeight: 48, justifyContent: "center" }}
            accessibilityRole="button"
            disabled={busy}
            onPress={() =>
              void action(async () => {
                await onCheck(item.id);
              })
            }
          >
            <Text style={{ color: palette.lavender }}>Talebimi kontrol et</Text>
          </Pressable>
        </View>
      ))}
    </View>
  );
}
