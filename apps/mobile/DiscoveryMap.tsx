import { useState } from "react";
import { StreetDetail } from "./StreetDetail";
import { StudioIcon } from "./StudioIcon";
import { Image, View, Pressable, ScrollView } from "react-native";
import { storefront } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
type Place = storefront.Storefront & {
  businessId: string;
  name: string;
  verified?: boolean;
  city?: string | null;
  district?: string | null;
};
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
  const [facet, filter] = useState<storefront.Facet>("all");
  const pins = storefront.places(items);
  const points = pins.filter(({ row }) => facet === "all" || !!row[facet]);
  const choices = storefront.facets.filter(([key]) => key !== "point");
  const header = (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ gap: 8 }}
    >
      {choices.map(([key, label]) => (
        <Pressable
          key={key}
          accessibilityRole="button"
          accessibilityState={{ selected: key === facet }}
          onPress={() => filter(key)}
          style={{
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 12,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: key === facet ? p.lavender : p.border,
            backgroundColor: key === facet ? p.raised : p.field,
          }}
        >
          <Text style={{ color: key === facet ? p.lavender : p.text }}>
            {label}
          </Text>
        </Pressable>
      ))}
    </ScrollView>
  );
  const active = points.find((x) => x.row.businessId === selected) ?? points[0];
  if (!pins.length) return null;
  if (!active)
    return (
      <View style={{ gap: 10 }}>
        {header}
        <Text>Haritada bu filtreyle eşleşen işletme yok.</Text>
      </View>
    );
  return (
    <View
      style={{
        gap: 10,
        backgroundColor: p.surface,
        borderRadius: 20,
        padding: 12,
        borderWidth: 1,
        borderColor: p.border,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="discover" size={19} />
        <Text style={{ color: p.lavender, fontWeight: "600" }}>
          Konum özeti · {points.length} işletme · Kuzey ↑
        </Text>
      </View>
      {header}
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
      <View
        style={{
          flexDirection: "row",
          gap: 12,
          alignItems: "center",
          paddingVertical: 4,
        }}
      >
        {active.row.cover && (
          <Image
            source={{ uri: active.row.cover }}
            accessible={false}
            style={{ width: 80, height: 76, borderRadius: 14 }}
          />
        )}
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontWeight: "700", fontSize: 17 }}>
            {active.row.name}
          </Text>
          {!!(active.row.district || active.row.city) && (
            <Text style={{ color: p.muted }}>
              {[active.row.district, active.row.city]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          )}
          {active.row.verified && (
            <Text style={{ color: p.lavender }}>✓ Doğrulanmış işletme</Text>
          )}
        </View>
      </View>
      {active.row.point && (
        <StreetDetail
          key={active.row.businessId}
          point={active.row.point}
          name={active.row.name}
        />
      )}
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
