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
          {card.title ? (
            <Text style={{ fontSize: 17, fontWeight: "600" }}>
              {card.title}
            </Text>
          ) : null}
          {card.lines.map((line, i) => (
            <Text key={i} style={{ color: palette.muted }}>
              {line}
            </Text>
          ))}
          {card.actions.map((a) => (
            <Pressable
              accessibilityRole="button"
              disabled={props.busy}
              key={a.label}
              onPress={a.click}
              style={{
                padding: 14,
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
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}
