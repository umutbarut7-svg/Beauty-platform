import { ActionButton } from "./ActionButton";
import { useState } from "react";
import { View } from "react-native";
import {
  markCustomerNotificationRead,
  readCustomerRewards,
  rewardLabel,
  formatMinorUnits,
  readVisibleNotifications,
  readCustomerNotifications,
  type CustomerNotificationPage,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text } from "./ui";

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

  const [rewards, setRewards] =
    useState<Awaited<ReturnType<typeof readCustomerRewards>>>();
  const count = Math.min(20, page?.items.filter((x) => !x.readAt).length ?? 0);
  async function history(more: boolean) {
    if (!more) setRewards(undefined);
    setRewards(await readCustomerRewards(api, more ? rewards : undefined));
  }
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
      <ActionButton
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
          {count > 1 && (
            <ActionButton
              title={"İlk " + count + " bildirimi okundu işaretle"}
              disabled={busy}
              onPress={() =>
                void run(async () =>
                  setPage(await readVisibleNotifications(api, page)),
                )
              }
            />
          )}
          {page.items.map((item) => (
            <View key={item.id} style={{ gap: 4 }}>
              <Text>{item.subject || item.business.name}</Text>
              <Text>{item.body}</Text>
              <Text>
                {item.business.name} ·{" "}
                {new Date(item.createdAt).toLocaleString("tr-TR")}
              </Text>
              {!item.readAt && (
                <ActionButton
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
            <ActionButton
              title="Daha eski bildirimler"
              disabled={busy}
              onPress={() => void run(() => load(page.nextCursor ?? undefined))}
            />
          )}
        </>
      )}
      <Text accessibilityRole="header">Davet ödüllerim</Text>
      <ActionButton
        title={rewards ? "Ödülleri yenile" : "Ödülleri göster"}
        disabled={busy}
        onPress={() => void run(() => history(false))}
      />
      {rewards && (
        <>
          <Text>Bu kayıtlar ödeme sırasında kullanılamaz.</Text>
          {!rewards.items.length && <Text>Henüz kayıtlı ödül yok.</Text>}
          {rewards.items.map((r) => (
            <View key={r.id} style={{ gap: 4, paddingVertical: 10 }}>
              <Text style={{ fontWeight: "600" }}>
                {r.businessName} · {rewardLabel(r)}
              </Text>
              {r.creditStatus === "RECORDED" && (
                <Text>
                  {formatMinorUnits(r.eligibleRemainderMinor, r.currency)}
                </Text>
              )}
              <Text>
                {new Date(r.createdAt).toLocaleDateString("tr-TR")}
                {r.expiresAt && r.creditStatus === "RECORDED"
                  ? " · Son gün " +
                    new Date(r.expiresAt).toLocaleString("tr-TR")
                  : ""}
              </Text>
            </View>
          ))}
          {rewards.nextCursor && (
            <ActionButton
              title="Önceki ödüller"
              disabled={busy}
              onPress={() => void run(() => history(true))}
            />
          )}
        </>
      )}{" "}
    </View>
  );
}
