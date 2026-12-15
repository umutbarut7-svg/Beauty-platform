import { useState } from "react";
import { View, Pressable, ScrollView } from "react-native";
import { storefront } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
type Place = storefront.Storefront & { businessId: string; name: string };
export function DiscoveryMap({
  items,
  busy,
  open,
}: {
  items: Place[];
  busy: boolean;
  open: (id: string) => void;
}) {
  const p = useOrzellPalette();
  const [selected, pick] = useState("");
  const points = storefront.places(items);
  const active = points.find((x) => x.row.businessId === selected) ?? points[0];
  if (!active) return null;
  return (
    <View
      style={{
        gap: 10,
        backgroundColor: p.surface,
        borderRadius: 20,
        padding: 12,
      }}
    >
      <Text style={{ color: p.lavender }}>Konum haritası · Kuzey ↑</Text>
      <View
        style={{
          width: "100%",
          aspectRatio: 2,
          borderRadius: 14,
          backgroundColor: p.field,
          overflow: "hidden",
        }}
      >
        {Array.from({ length: 9 }, (_, i) => (
          <View
            key={i}
            style={{
              position: "absolute",
              backgroundColor: p.border,
              ...(i < 6
                ? {
                    width: 1,
                    height: "100%",
                    left: `${((i + 1) * 100) / 7}%` as const,
                  }
                : {
                    height: 1,
                    width: "100%",
                    top: `${(i - 5) * 25}%` as const,
                  }),
            }}
          />
        ))}
        {points.map(({ row, left, top }, i) => (
          <Pressable
            key={row.businessId}
            accessibilityLabel={row.name}
            accessibilityRole="button"
            accessibilityState={{ selected: row === active.row }}
            onPress={() => pick(row.businessId)}
            hitSlop={8}
            style={{
              position: "absolute",
              left: `${left}%`,
              top: `${top}%`,
              marginTop: -14,
              marginLeft: -14,
              width: 28,
              height: 28,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: p.lavender,
              backgroundColor: row === active.row ? p.primary : p.raised,
              justifyContent: "center",
              alignItems: "center",
              zIndex: row === active.row ? 2 : 1,
            }}
          >
            <Text style={{ color: row === active.row ? "white" : p.text }}>
              {i + 1}
            </Text>
          </Pressable>
        ))}
      </View>
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {points.map(({ row }, i) => (
          <Pressable
            key={row.businessId}
            accessibilityRole="button"
            accessibilityState={{ selected: row === active.row }}
            onPress={() => pick(row.businessId)}
            style={{
              padding: 12,
              borderRadius: 12,
              backgroundColor: row === active.row ? p.raised : p.field,
            }}
          >
            <Text style={{ color: p.text }}>
              {i + 1} · {row.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={{ padding: 14, borderRadius: 14, backgroundColor: p.primary }}
        onPress={() => open(active.row.businessId)}
      >
        <Text style={{ color: "white" }}>
          {active.row.name} · Hizmetleri gör ›
        </Text>
      </Pressable>
    </View>
  );
}
