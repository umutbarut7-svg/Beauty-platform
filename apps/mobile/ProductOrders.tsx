import { ProductPicture } from "./ProductPicture";
import { formatPrice } from "./ui";
import { useState } from "react";
import { randomUUID } from "expo-crypto";
import { View, Pressable } from "react-native";
import { productOrders } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function ProductOrders(props: productOrders.Props) {
  const [state, set] = useState<productOrders.State>({ cart: [] });
  const palette = useOrzellPalette();
  return (
    <View style={{ gap: 12 }}>
      {state.message ? (
        <Text accessibilityRole="alert">{state.message}</Text>
      ) : null}
      {productOrders.cards(props, state, set, randomUUID).map((card) => (
        <View
          key={card.key}
          style={{
            borderWidth: 1,
            borderColor: palette.border,
            backgroundColor: palette.field,
            borderRadius: 18,
            padding: 16,
            gap: 10,
          }}
        >
          {card.product ? (
            <View
              style={{ flexDirection: "row", gap: 12, alignItems: "center" }}
            >
              <ProductPicture value={card.product.publicThumbnail} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontSize: 16, fontWeight: "600" }}>
                  {card.title}
                </Text>
                {(card.product.brand || card.product.colorCode) && (
                  <Text style={{ color: palette.muted, fontSize: 13 }}>
                    {[card.product.brand, card.product.colorCode]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                )}
                <Text style={{ color: palette.lavender, fontWeight: "600" }}>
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
            <Text key={i} style={{ color: palette.muted }}>
              {line}
            </Text>
          ))}
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {card.actions.map((a) => (
              <Pressable
                accessibilityRole="button"
                disabled={props.busy}
                key={
                  card.product && a.label.startsWith("Randevuya ekle · ")
                    ? "Randevuya ekle"
                    : a.label
                }
                accessibilityLabel={a.label}
                onPress={a.click}
                style={{
                  flexGrow: 1,
                  minHeight: 44,
                  justifyContent: "center",
                  paddingHorizontal: 10,
                  borderRadius: 14,
                  backgroundColor: palette.raised,
                }}
              >
                <Text
                  style={{
                    textAlign: "center",
                    color: palette.lavender,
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
