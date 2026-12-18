import type { PickupScope } from "./pickup-recovery";
import { StudioIcon } from "./StudioIcon";
import { ProductPicture } from "./ProductPicture";
import { formatPrice } from "./ui";
import { useState, useEffect, useRef, useEffectEvent } from "react";
import { randomUUID } from "expo-crypto";
import { View, Pressable, useWindowDimensions } from "react-native";
import { compactProductCard } from "./product-card-layout";
import { productOrders, b2bPicture } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function ProductOrders(
  props: productOrders.Props & { recovery?: PickupScope },
) {
  const recovery = props.mode === "shop" ? props.recovery : undefined;
  const [state, set] = useState<productOrders.State>(
    () => recovery?.restore() ?? { cart: [] },
  );
  const commit = recovery?.writer(state, set) ?? set;
  useEffect(
    () =>
      recovery?.observe((receipt) => {
        if (receipt.kind !== "pickup") return;
        set((old) =>
          productOrders.matchesPending(receipt, old, receipt.businessId)
            ? {
                ...old,
                cart: [],
                pending: undefined,
                confirm: undefined,
                review: [],
                message: "Sipariş kaydı bulundu · " + receipt.id,
              }
            : old,
        );
      }),
    [recovery],
  );
  const [expanded, expand] = useState<string>();
  const [contentWidth, setContentWidth] = useState<number>();
  const { width, fontScale } = useWindowDimensions();
  const compact = compactProductCard(contentWidth ?? width, fontScale);
  const palette = useOrzellPalette();
  const reviewed =
    props.mode === "shop" ? props.catalogView?.reviewed : undefined;
  useEffect(() => {
    if (reviewed?.length)
      set((old) => productOrders.syncReviewedProducts(old, reviewed));
  }, [reviewed]);
  // StorefrontSections mounts the shop only after the customer selects
  // Products. Switching back and forth keeps both carts and the loaded page.
  const opened = useRef(false);
  const mounted = useRef(false);
  const openCatalog = useEffectEvent(() => {
    if (
      opened.current ||
      props.busy ||
      props.mode !== "shop" ||
      !props.catalogView ||
      props.catalogView.query.trim() ||
      state.goods
    )
      return;
    const { api, businessId, catalogView } = props;
    void props.run(async () => {
      opened.current = true;
      const page = await productOrders.readCatalog(api, businessId);
      if (!mounted.current) return;
      catalogView.onProducts?.(page.items);
      set((old) => ({
        ...old,
        goods: page,
        goodsQuery: "",
        review: productOrders.reviewProducts(
          old.cart,
          old.review ?? [],
          page.items,
        ),
      }));
    });
  });
  useEffect(() => {
    mounted.current = true;
    openCatalog();
    return () => {
      mounted.current = false;
    };
  }, [props.busy]);
  return (
    <View
      onLayout={(event) => {
        const measured = event.nativeEvent.layout.width;
        if (measured > 0) setContentWidth(measured);
      }}
      style={{ gap: 12 }}
    >
      {state.pending && (
        <Text
          accessibilityRole="alert"
          style={{ lineHeight: 21, color: palette.text }}
        >
          Bekleyen siparişin var. Yeni sipariş vermeden önce aşağıdaki
          siparişlerini yenile.
        </Text>
      )}
      {state.message ? (
        <Text accessibilityRole="alert">{state.message}</Text>
      ) : null}
      {productOrders.cards(props, state, commit, randomUUID).map((card) => (
        <View
          key={card.key}
          style={{
            backgroundColor:
              card.product || card.key === "catalog"
                ? "transparent"
                : palette.field,
            borderRadius: 18,
            padding: card.product || card.key === "catalog" ? 0 : 14,
            gap: 10,
            marginBottom: 8,
          }}
        >
          {card.product ? (
            <View
              style={{
                flexDirection:
                  compact ||
                  (expanded === card.key &&
                    b2bPicture(card.product.publicThumbnail))
                    ? "column"
                    : "row",
                alignItems: "center",
                marginBottom: 6,
              }}
            >
              {b2bPicture(card.product.publicThumbnail) ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    card.title +
                    (expanded === card.key
                      ? " · fotoğrafı küçült"
                      : " · fotoğrafı büyüt")
                  }
                  accessibilityState={{ expanded: expanded === card.key }}
                  onPress={() =>
                    expand((old) => (old === card.key ? undefined : card.key))
                  }
                >
                  <ProductPicture
                    value={card.product.publicThumbnail}
                    size={expanded === card.key ? 192 : 108}
                  />
                </Pressable>
              ) : (
                <ProductPicture size={48} />
              )}
              <View
                style={
                  compact ||
                  (expanded === card.key &&
                    b2bPicture(card.product.publicThumbnail))
                    ? { alignSelf: "stretch", marginTop: 10, gap: 4 }
                    : { flex: 1, marginLeft: 12, gap: 4 }
                }
              >
                <Text
                  style={{ fontSize: 17, lineHeight: 22, fontWeight: "600" }}
                >
                  {card.title}
                </Text>
                {(card.product.variantLabel ||
                  card.product.brand ||
                  card.product.colorCode) && (
                  <Text style={{ color: palette.muted, fontSize: 13 }}>
                    {card.product.variantLabel ??
                      [card.product.brand, card.product.colorCode]
                        .filter(Boolean)
                        .join(" · ")}
                  </Text>
                )}
                <Text
                  style={{
                    color: palette.lavender,
                    fontSize: 17,
                    fontWeight: "600",
                  }}
                >
                  {formatPrice(card.product.price, card.product.currency)}
                  {card.product.availability === "OUT_OF_STOCK"
                    ? " · Tükendi"
                    : ""}
                </Text>
              </View>
            </View>
          ) : card.title ? (
            <Text style={{ fontSize: 17, fontWeight: "600" }}>
              {card.title}
            </Text>
          ) : null}
          {(card.product
            ? [card.product.description].filter(Boolean)
            : card.lines
          ).map((line, i) => (
            <Text
              key={i}
              style={{ color: palette.muted, lineHeight: 21, marginBottom: 4 }}
            >
              {line}
            </Text>
          ))}
          {card.basketSummary && (
            <Text
              accessibilityLiveRegion="polite"
              style={{
                color: palette.lavender,
                fontSize: 14,
                lineHeight: 20,
                fontWeight: "600",
              }}
            >
              {card.basketSummary}
            </Text>
          )}
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {card.actions.map((a) => (
              <Pressable
                accessibilityRole="button"
                disabled={props.busy}
                accessibilityState={{ disabled: props.busy }}
                key={
                  card.product && a.label.startsWith("Randevuya ekle · ")
                    ? "Randevuya ekle"
                    : a.label
                }
                accessibilityLabel={
                  card.orderId
                    ? [card.title, "Sipariş " + card.orderId, a.label].join(
                        " · ",
                      )
                    : card.product && !a.label.startsWith("Randevuya ekle · ")
                      ? card.title + " · " + a.label
                      : a.label
                }
                onPress={a.click}
                style={{
                  flexGrow: 1,
                  maxWidth: "100%",
                  flexShrink: 1,
                  marginHorizontal: card.product && compact ? 0 : 2,
                  flexBasis: card.product && compact ? "100%" : undefined,
                  minHeight: 44,
                  justifyContent: "center",
                  paddingHorizontal: 10,
                  paddingVertical: card.product && compact ? 6 : undefined,
                  borderRadius: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  backgroundColor:
                    a.label === "Yeni fiyatı kabul et" ||
                    a.label === "İşletmeden teslimi onayla"
                      ? palette.primary
                      : palette.raised,
                }}
              >
                {card.product && a.label === "Sepete ekle" && (
                  <StudioIcon name="plus" size={15} />
                )}
                <Text
                  style={{
                    flexShrink: 1,
                    textAlign: "center",
                    color:
                      a.label === "Yeni fiyatı kabul et" ||
                      a.label === "İşletmeden teslimi onayla"
                        ? "#fff"
                        : palette.lavender,
                    fontWeight: "600",
                  }}
                >
                  {card.product && a.label.startsWith("Randevuya ekle · ")
                    ? "Randevuya ekle"
                    : a.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}
