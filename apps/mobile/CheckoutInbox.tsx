import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import {
  productOrders,
  bookingBasket,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, formatPrice, useOrzellPalette } from "./ui";
import type { PickupRecovery } from "./pickup-recovery";

const labels: Record<string, string> = {
  PENDING: "Bekliyor",
  CONFIRMED: "Onaylandı",
  CHECKED_IN: "Giriş yapıldı",
  IN_PROGRESS: "İşlem başladı",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal edildi",
  NO_SHOW: "Gelinmedi",
  DELIVERED: "Teslim edildi",
  PARTIALLY_RETURNED: "Kısmen iade edildi",
  RETURNED: "İade edildi",
};
export function CheckoutInbox({
  api,
  owner,
  recovery,
  revision,
  busy,
  run,
}: {
  api: MvpApiClient;
  owner: string;
  recovery: PickupRecovery;
  revision: number;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const [refresh, reload] = useState(0);
  const [page, set] =
    useState<Awaited<ReturnType<typeof productOrders.readCheckoutReceipts>>>();
  const [failed, fail] = useState(false);
  const [loading, wait] = useState(true);
  useEffect(() => {
    let current = true;
    wait(true);
    productOrders
      .readCheckoutReceipts(api)
      .then(
        (result) => {
          if (!current) return;
          for (const receipt of result.items) recovery.confirm(owner, receipt);
          set(result);
          fail(false);
        },
        () => {
          if (current) fail(true);
        },
      )
      .finally(() => {
        if (current) wait(false);
      });
    return () => {
      current = false;
    };
  }, [api, owner, recovery, revision, refresh]);
  const item = page?.items[0];
  if (!item && !failed) return null;
  const action = (title: string, fn: () => Promise<void>) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || loading}
      onPress={() => void run(fn)}
      style={{
        minHeight: 44,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 14,
        backgroundColor: p.raised,
      }}
    >
      <Text style={{ color: p.lavender, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
  return (
    <View
      style={{
        padding: 16,
        gap: 8,
        backgroundColor: p.surface,
        borderRadius: 18,
      }}
    >
      {failed ? (
        <>
          <Text accessibilityRole="alert">
            Önceki işlem sonucu okunamadı. Tekrar sipariş vermeden önce
            kayıtlarını kontrol et.
          </Text>
          {action("Kayıtları yeniden kontrol et", async () =>
            reload((n) => n + 1),
          )}
        </>
      ) : item ? (
        <>
          <Text
            accessibilityRole="header"
            style={{ fontSize: 18, fontWeight: "600" }}
          >
            {item.kind === "pickup" ? "Ürün siparişi" : "Randevu"} ·{" "}
            {labels[item.status]}
          </Text>
          <Text style={{ fontWeight: "600" }}>{item.businessName}</Text>
          {item.kind === "booking" && (
            <>
              <Text>
                {item.service}
                {item.staff ? " · " + item.staff : ""}
              </Text>
              <Text>
                {new Date(item.startsAt).toLocaleString("tr-TR", {
                  timeZone: item.timezone,
                  year: "numeric",
                  day: "numeric",
                  month: "long",
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                · {item.timezone}
              </Text>
              <Text>
                Hizmet · {formatPrice(item.servicePrice, item.currency)}
              </Text>
            </>
          )}
          {item.kind === "pickup" && (
            <Text>{new Date(item.createdAt).toLocaleString("tr-TR")}</Text>
          )}
          {item.products.map((line) => (
            <Text key={line.productId}>
              {line.name} · {line.quantity} ×{" "}
              {formatPrice(line.price, item.currency)}
              {"returnedQuantity" in line && line.returnedQuantity
                ? " · İade " + line.returnedQuantity
                : ""}
            </Text>
          ))}
          {item.products.length > 0 && (
            <Text>
              Ürünler ·{" "}
              {formatPrice(
                item.kind === "pickup"
                  ? item.total
                  : bookingBasket.total(item.products, item.currency),
                item.currency,
              )}
            </Text>
          )}
          <Text selectable style={{ fontSize: 12, color: p.muted }}>
            Kayıt {item.id}
          </Text>
          <Text style={{ lineHeight: 20, color: p.muted }}>
            Bu kayıt sunucuda doğrulandı. Bildirimi kapatmak siparişi, randevuyu
            veya ödemeyi değiştirmez.
          </Text>
          {action(
            page.items.length > 1 || page.more
              ? "Gördüm · Sonraki kayıt"
              : "Kaydı gördüm",
            async () => {
              try {
                await productOrders.acknowledgeCheckout(api, item);
              } finally {
                reload((n) => n + 1);
              }
            },
          )}
        </>
      ) : null}
    </View>
  );
}
