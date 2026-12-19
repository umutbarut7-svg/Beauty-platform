import { checkoutSummary } from "./checkout-summary";
import { StudioIcon } from "./StudioIcon";
import { useEffect, useState } from "react";
import { AppState, Pressable, View } from "react-native";
import { productOrders, type MvpApiClient } from "@beauty-platform/types";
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
  showCheck,
  busy,
  run,
}: {
  api: MvpApiClient;
  owner: string;
  recovery: PickupRecovery;
  revision: number;
  showCheck: boolean;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const [expanded, expand] = useState<string>();
  const [refresh, reload] = useState(0);
  const [page, set] =
    useState<Awaited<ReturnType<typeof productOrders.readCheckoutReceipts>>>();
  const [failed, fail] = useState(false);
  const [loading, wait] = useState(true);
  useEffect(() => {
    // Ignore transient "inactive" events (permission prompts, control centre).
    // Invalidate the read immediately, even if React batches background and return.
    let background = AppState.currentState === "background";
    let generation = 0;
    async function read() {
      const request = ++generation;
      wait(true);
      set(undefined);
      fail(false);
      try {
        const result = await productOrders.readCheckoutReceipts(api);
        if (request !== generation) return;
        for (const receipt of result.items) recovery.confirm(owner, receipt);
        set(result);
      } catch {
        if (request === generation) fail(true);
      } finally {
        if (request === generation) wait(false);
      }
    }
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        background = true;
        generation++;
        wait(true);
        set(undefined);
        expand(undefined);
      } else if (state === "active" && background) {
        background = false;
        void read();
      }
    });
    if (!background) void read();
    return () => {
      generation++;
      subscription.remove();
    };
  }, [api, owner, recovery, revision, refresh]);
  const item = page?.items[0];
  const summary = item ? checkoutSummary(item) : undefined;
  const open = !!summary && summary.reference === expanded;
  if (!item && !failed && !showCheck) return null;
  const action = (title: string, fn: () => Promise<void>) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || loading}
      accessibilityState={{ disabled: busy || loading, busy: loading }}
      onPress={() => {
        if (!busy && !loading) void run(fn);
      }}
      style={{
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 8,
        justifyContent: "center",
        alignItems: "center",
        borderRadius: 14,
        backgroundColor: p.raised,
      }}
    >
      <Text
        style={{ color: p.lavender, fontWeight: "600", textAlign: "center" }}
      >
        {title}
      </Text>
    </Pressable>
  );
  if (!item && !failed)
    return (
      <View style={{ gap: 6 }}>
        {refresh > 0 && !loading && (
          <Text accessibilityLiveRegion="polite" style={{ color: p.muted }}>
            Görülmemiş kayıt bulunamadı. İşlemin sürüyorsa biraz sonra tekrar
            kontrol et.
          </Text>
        )}
        {action(
          loading
            ? "Kayıtlar kontrol ediliyor…"
            : "Bekleyen kayıtları kontrol et",
          async () => reload((n) => n + 1),
        )}
      </View>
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
      ) : item && summary ? (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <StudioIcon
              name={item.kind === "booking" ? "bookings" : "inventory"}
              size={17}
            />
            <Text
              accessibilityRole="header"
              style={{ flex: 1, fontSize: 17, fontWeight: "600" }}
            >
              {item.kind === "pickup" ? "Ürün siparişi" : "Randevu"} ·{" "}
              {labels[item.status]}
            </Text>
          </View>
          <Text style={{ fontWeight: "600", fontSize: 19 }}>
            {item.businessName}
          </Text>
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
              {item.products.length > 0 && (
                <Text>
                  Hizmet · {formatPrice(item.servicePrice, item.currency)}
                </Text>
              )}
            </>
          )}
          {item.kind === "pickup" && (
            <Text>{new Date(item.createdAt).toLocaleString("tr-TR")}</Text>
          )}
          {item.products.slice(0, open ? undefined : 2).map((line) => (
            <Text key={line.productId}>
              {line.name}
              {line.variantLabel ? " · " + line.variantLabel : ""} ·{" "}
              {line.quantity} × {formatPrice(line.price, item.currency)}
              {"returnedQuantity" in line && line.returnedQuantity
                ? " · İade " + line.returnedQuantity
                : ""}
            </Text>
          ))}
          {item.products.length > 2 && (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              onPress={() => expand(open ? undefined : summary.reference)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: p.lavender, fontWeight: "600" }}>
                {open
                  ? "Daha az göster"
                  : "Tüm ürünleri gör · " + summary.units + " adet"}
              </Text>
            </Pressable>
          )}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
            }}
          >
            <Text style={{ color: p.muted }}>{summary.title}</Text>
            <Text
              style={{
                fontSize: 19,
                fontWeight: "600",
                fontVariant: ["tabular-nums"],
              }}
            >
              {formatPrice(summary.amount, item.currency)}
            </Text>
          </View>
          <Text selectable style={{ fontSize: 12, color: p.muted }}>
            Kayıt {item.id}
          </Text>
          <Text style={{ lineHeight: 20, color: p.muted }}>
            Bu tutar ödeme durumunu göstermez. Bildirimi kapattığında kaydın
            korunur.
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
