import { useState } from "react";
import { Pressable, View } from "react-native";
import {
  markCustomerNotificationRead,
  readCustomerNotifications,
  type CustomerNotificationPage,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

function NotificationAction({
  title,
  accessibilityLabel,
  disabled,
  onPress,
}: {
  title: string;
  accessibilityLabel?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  const palette = useOrzellPalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        justifyContent: "center",
        padding: 12,
        borderRadius: 12,
        backgroundColor: palette.raised,
        opacity: disabled ? 0.55 : pressed ? 0.78 : 1,
      })}
    >
      <Text
        style={{
          fontWeight: "600",
          textAlign: "center",
          color: palette.lavender,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
export function CustomerNotifications({
  api,
  busy,
  run,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [page, setPage] = useState<CustomerNotificationPage | null>(null);

  async function load(after?: string) {
    const next = await readCustomerNotifications(api, after);
    setPage((previous) =>
      after && previous
        ? { ...next, items: [...previous.items, ...next.items] }
        : next,
    );
  }

  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Bildirimler</Text>
      <NotificationAction
        title={page ? "Bildirimleri yenile" : "Bildirimleri göster"}
        disabled={busy}
        onPress={() => void run(() => load())}
      />
      {page && (
        <>
          <Text accessibilityLiveRegion="polite">
            Okunmamış bildirim: {page.unreadCount}
          </Text>
          {page.items.length === 0 && <Text>Henüz bildirim yok.</Text>}
          {page.items.map((item) => (
            <View key={item.id} style={{ gap: 4 }}>
              <Text>{item.subject || item.business.name}</Text>
              <Text>{item.body}</Text>
              <Text>
                {item.business.name} ·{" "}
                {new Date(item.createdAt).toLocaleString("tr-TR")}
              </Text>
              {!item.readAt && (
                <NotificationAction
                  title="Okundu işaretle"
                  accessibilityLabel={`${item.subject || item.business.name} bildirimini okundu işaretle`}
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      await markCustomerNotificationRead(api, item.id);
                      setPage((current) =>
                        current
                          ? {
                              ...current,
                              unreadCount: Math.max(0, current.unreadCount - 1),
                              items: current.items.map((notice) =>
                                notice.id === item.id
                                  ? {
                                      ...notice,
                                      readAt: new Date().toISOString(),
                                    }
                                  : notice,
                              ),
                            }
                          : current,
                      );
                    })
                  }
                />
              )}
            </View>
          ))}
          {page.nextCursor && (
            <NotificationAction
              title="Daha eski bildirimler"
              disabled={busy}
              onPress={() => void run(() => load(page.nextCursor ?? undefined))}
            />
          )}
        </>
      )}
    </View>
  );
}
