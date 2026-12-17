import { PublishedCover } from "./PublishedCover";
import { useState } from "react";
import { StreetDetail } from "./StreetDetail";
import { StudioIcon } from "./StudioIcon";
import { View, Pressable, ScrollView } from "react-native";
import { googlePlaces, storefront } from "@beauty-platform/types";
import {
  mapResults,
  orzellScore,
  streetScope,
  type DiscoveryPlace,
  type RatingSort,
} from "./discovery-view";
import { AppText as Text, useOrzellPalette } from "./ui";
export function DiscoveryMap({
  items,
  busy,
  open,
}: {
  items: DiscoveryPlace[];
  busy: boolean;
  open: (id: string) => void;
}) {
  const p = useOrzellPalette();
  const [selected, pick] = useState("");
  const [streetId, showStreet] = useState("");
  const [showUnlocated, setShowUnlocated] = useState(false);
  const [facet, filter] = useState<storefront.Facet>("all");
  const [width, measure] = useState(0);
  const [selectedRegion, selectRegion] = useState("");
  const [order, setOrder] = useState<RatingSort>("default");
  const { located, unlocated, regions, filtered } = mapResults(
    items,
    facet,
    selectedRegion,
    order,
  );
  const points = storefront.places(filtered);
  const choices = storefront.facets.filter(([key]) => key !== "point");
  const header = (
    <View style={{ gap: 8 }}>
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
            onPress={() => {
              filter(key);
              showStreet("");
            }}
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
      {(regions.length > 1 || !!selectedRegion) && (
        <ScrollView
          horizontal
          contentContainerStyle={{ gap: 8 }}
          showsHorizontalScrollIndicator={false}
        >
          {["", ...regions].map((area) => (
            <Pressable
              key={area || "all"}
              accessibilityRole="button"
              accessibilityState={{ selected: area === selectedRegion }}
              onPress={() => {
                selectRegion(area);
                showStreet("");
              }}
              style={{
                minHeight: 44,
                justifyContent: "center",
                paddingHorizontal: 12,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: area === selectedRegion ? p.lavender : p.border,
                backgroundColor: area === selectedRegion ? p.raised : p.field,
              }}
            >
              <Text>{area || "Tüm bölgeler"}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <ScrollView
        horizontal
        contentContainerStyle={{ gap: 8 }}
        showsHorizontalScrollIndicator={false}
      >
        {(
          [
            ["default", "Arama sırası"],
            ["orzell", "ORZELL puanı"],
            ["google", "Google puanı"],
          ] as const
        ).map(([value, label]) => (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityState={{ selected: value === order }}
            onPress={() => {
              setOrder(value);
              pick("");
              showStreet("");
            }}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 12,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: value === order ? p.lavender : p.border,
              backgroundColor: value === order ? p.raised : p.field,
            }}
          >
            <Text>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
  const active = points.find((x) => x.row.businessId === selected) ?? points[0];
  const scope = streetScope(active?.row);
  // A refreshed publication (even with the same business id) must not
  // inherit an explicit street-map opening for different coordinates.
  if (streetId && streetId !== scope) showStreet("");
  const streetOpen = !!scope && streetId === scope;
  const orzell = orzellScore(active?.row.rating);
  const google = googlePlaces.parseGoogleRating(active?.row.googleRating);
  // Preserve the 2:1 projection. Adjacent pins share a single touch target.
  const groups: { left: number; top: number; indices: number[] }[] = [];
  points.forEach(({ left, top }, i) => {
    const near = groups.find(
      (g) =>
        width > 0 &&
        Math.abs(g.left - left) * width < 4400 &&
        Math.abs(g.top - top) * width < 8800,
    );
    if (near) near.indices.push(i);
    else groups.push({ left, top, indices: [i] });
  });
  // A map is not the entire search result: an unpublished or invalid point
  // must never silently hide a business or create an invented marker.
  const otherResults = unlocated.length > 0 && (
    <View
      style={{
        borderWidth: 1,
        borderColor: p.border,
        borderRadius: 14,
        backgroundColor: p.field,
        paddingHorizontal: 10,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Harita konumu olmayan ${unlocated.length} işletme`}
        accessibilityState={{ expanded: showUnlocated, disabled: busy }}
        disabled={busy}
        onPress={() => setShowUnlocated((value) => !value)}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 7,
          minHeight: 44,
        }}
      >
        <StudioIcon name="workspace" size={16} />
        <Text
          style={{ flex: 1, fontSize: 13, color: p.text, fontWeight: "600" }}
        >
          {unlocated.length} işletmenin harita konumu yok
        </Text>
        <Text style={{ color: p.lavender, fontWeight: "600" }}>
          {showUnlocated ? "−" : "+"}
        </Text>
      </Pressable>
      {showUnlocated && (
        <View style={{ gap: 6, paddingBottom: 8 }}>
          <Text style={{ fontSize: 12, color: p.muted }}>
            Arama sonuçları · harita filtreleri dışında
          </Text>
          {unlocated.map((row) => (
            <Pressable
              key={row.businessId}
              accessibilityRole="button"
              accessibilityLabel={row.name + " · İşletmeyi gör"}
              disabled={busy}
              onPress={() => open(row.businessId)}
              style={{
                minHeight: 44,
                borderTopWidth: 1,
                borderColor: p.border,
                flexDirection: "row",
                alignItems: "center",
                gap: 7,
                paddingVertical: 7,
              }}
            >
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ color: p.text, fontWeight: "600" }}>
                  {row.name}
                </Text>
                {!!(row.district || row.city) && (
                  <Text style={{ color: p.muted, fontSize: 12 }}>
                    {[row.district, row.city].filter(Boolean).join(" · ")}
                  </Text>
                )}
              </View>
              <Text style={{ color: p.lavender }}>›</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
  if (!located.length) return otherResults || null;
  if (!active)
    return (
      <View style={{ gap: 10 }}>
        {header}
        <Text>Haritada bu filtreyle eşleşen işletme yok.</Text>
        {otherResults}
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
          Konum görünümü · {points.length} işletme
        </Text>
      </View>
      {header}
      {otherResults}
      {active.row.point && (
        <StreetDetail
          busy={busy}
          key={scope}
          point={active.row.point}
          name={active.row.name}
          businessId={active.row.businessId}
          expanded={streetOpen}
          toggle={() => showStreet((id) => (id === scope ? "" : scope))}
          markers={filtered}
          select={(id) => {
            if (id !== active.row.businessId) {
              pick(id);
              showStreet("");
            }
          }}
        />
      )}
      {!streetOpen && (
        <>
          <Text style={{ color: p.muted, fontSize: 12 }}>
            Şematik konum görünümü · Gerçek sokaklar için haritayı aç.
          </Text>
          <View
            onLayout={(e) => measure(e.nativeEvent.layout.width)}
            style={{
              width: "100%",
              height: width > 0 ? width / 2 : 160,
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
            {groups.map(({ left, top, indices }) => {
              const position = indices.findIndex(
                (i) => points[i]?.row === active.row,
              );
              const current = position >= 0;
              const next =
                points[indices[(position + 1) % indices.length]!]!.row;
              const multiple = indices.length > 1;
              return (
                <Pressable
                  key={indices[0]}
                  accessibilityLabel={
                    multiple
                      ? indices.length +
                        " işletme · " +
                        next.name +
                        " konumunu seç"
                      : next.name
                  }
                  accessibilityRole="button"
                  accessibilityState={{ selected: current }}
                  onPress={() => {
                    pick(next.businessId);
                    showStreet("");
                  }}
                  hitSlop={6}
                  style={{
                    position: "absolute",
                    left: `${left}%`,
                    top: `${top}%`,
                    marginTop: -16,
                    marginLeft: -16,
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    borderWidth: current ? 2 : 1,
                    borderColor: p.lavender,
                    backgroundColor: current ? p.primary : p.raised,
                    justifyContent: "center",
                    alignItems: "center",
                    zIndex: current ? 2 : 1,
                  }}
                >
                  <Text
                    style={{
                      color: current ? "white" : p.text,
                      fontSize: 13,
                      fontWeight: "600",
                    }}
                  >
                    {multiple ? "×" + indices.length : indices[0]! + 1}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {groups.length < points.length && (
            <Text style={{ color: p.muted, fontSize: 13 }}>
              Aynı bölgede birden fazla işletme var. İşarete dokunarak
              sıradakini seç.
            </Text>
          )}
        </>
      )}
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {points.map(({ row }, i) => (
          <Pressable
            key={row.businessId}
            accessibilityRole="button"
            accessibilityState={{ selected: row === active.row }}
            onPress={() => {
              pick(row.businessId);
              showStreet("");
            }}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 12,
              borderWidth: 1,
              borderColor: row === active.row ? p.lavender : p.border,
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
          padding: 12,
          borderRadius: 16,
          backgroundColor: p.field,
          borderColor: p.border,
          borderWidth: 1,
        }}
      >
        <PublishedCover
          key={active.row.businessId}
          uri={active.row.cover}
          name={active.row.name}
          thumbnail
          fallback={<StudioIcon name="workspace" size={28} />}
        />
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
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {orzell && (
          <Text style={{ color: p.lavender }}>
            ORZELL ★{" "}
            {orzellScore(active.row.rating)!
              .average.toFixed(1)
              .replace(".", ",")}{" "}
            ({orzell.count})
          </Text>
        )}
        {google && (
          <Text style={{ color: p.muted }}>
            {googlePlaces.googleRatingLabel(google)}
          </Text>
        )}
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        accessibilityLabel={active.row.name + " · Hizmetleri gör"}
        style={{
          padding: 14,
          borderRadius: 14,
          backgroundColor: p.primary,
          alignItems: "center",
        }}
        onPress={() => open(active.row.businessId)}
      >
        <Text style={{ color: "white" }}>İşletmeyi gör ›</Text>
      </Pressable>
    </View>
  );
}
