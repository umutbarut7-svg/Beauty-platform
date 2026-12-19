import { Directions } from "./Directions";
import { streetGroups, streetDeadline } from "./street-interaction";
import { useState, useEffect } from "react";
import {
  ScrollView,
  Image,
  Linking,
  Platform,
  Pressable,
  View,
} from "react-native";
import { storefront } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { tileLoadStatus } from "./discovery-view";

type Point = NonNullable<storefront.Storefront["point"]>;

type Marker = storefront.Storefront & { businessId: string; name: string };
export function StreetDetail({
  point,
  busy,
  name,
  businessId,
  expanded,
  toggle,
  markers,
  select,
}: {
  point: Point;
  busy: boolean;
  name: string;
  businessId: string;
  expanded: boolean;
  toggle: () => void;
  markers: readonly Marker[];
  select: (id: string) => void;
}) {
  const p = useOrzellPalette();
  const [width, resize] = useState(0);
  const [zoom, setZoom] = useState(16);
  const [linkError, linkFail] = useState(false);
  const [attempt, retry] = useState(0);
  function visit(url: string) {
    linkFail(false);
    void Linking.openURL(url).catch(() => linkFail(true));
  }
  const route = storefront.directions(point);
  if (!route) return null;
  function action(
    label: string,
    open: () => void,
    disabled = false,
    link = false,
  ) {
    return (
      <Pressable
        accessibilityRole={link ? "link" : "button"}
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={open}
        style={{
          maxWidth: "100%",
          minHeight: 44,
          minWidth: 44,
          justifyContent: "center",
          alignItems: "center",
          paddingHorizontal: 10,
          backgroundColor: p.raised,
          borderRadius: 14,
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <Text style={{ color: p.lavender, fontSize: 14, fontWeight: "600" }}>
          {label}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {Math.abs(point.latitude) <= 85 &&
          action(
            expanded ? "Sokakları kapat" : "Sokakları göster · OpenStreetMap",
            toggle,
          )}
        <Directions point={point} businessId={businessId} busy={busy} />
      </View>
      {expanded && (
        <>
          <View
            style={{
              overflow: "hidden",
              height: 256,
              width: "100%",
              maxWidth: 1024,
              borderRadius: 16,
              backgroundColor: p.field,
            }}
            onLayout={(e) => resize(Math.round(e.nativeEvent.layout.width))}
          >
            <StreetTiles
              key={JSON.stringify([
                point.latitude,
                point.longitude,
                width,
                zoom,
                attempt,
              ])}
              point={point}
              name={name}
              businessId={businessId}
              width={width}
              zoom={zoom}
              markers={markers}
              select={select}
              retry={() => retry((value) => value + 1)}
            />
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {action(
              "© OpenStreetMap contributors",
              () => visit("https://www.openstreetmap.org/copyright"),
              false,
              true,
            )}
            {action("− Uzaklaştır", () => setZoom(zoom - 1), zoom <= 14)}
            {action("+ Yakınlaştır", () => setZoom(zoom + 1), zoom >= 18)}
          </View>
        </>
      )}
      {linkError && <Text accessibilityRole="alert">Bağlantı açılamadı.</Text>}
    </View>
  );
}

// A stale image callback cannot mark a resized, retried or zoomed viewport
// ready, nor can its error collapse the new viewport.
function StreetTiles({
  point,
  name,
  businessId,
  width,
  zoom,
  markers,
  select,
  retry,
}: {
  point: Point;
  name: string;
  businessId: string;
  width: number;
  zoom: number;
  markers: readonly Marker[];
  select: (id: string) => void;
  retry: () => void;
}) {
  const p = useOrzellPalette();
  const [error, fail] = useState(false);
  const [loaded, markLoaded] = useState<ReadonlySet<string>>(new Set());
  const tiles = storefront.streetTiles(point, width, zoom);
  const status = tileLoadStatus(tiles, loaded, error);
  const ready = status === "ready";
  const [groupId, chooseGroup] = useState("");
  useEffect(() => {
    if (status === "loading" && width > 0)
      return streetDeadline(() => fail(true));
  }, [status, width]);
  const groups = ready
    ? streetGroups(
        storefront.streetMarkers(point, width, zoom, markers),
        businessId,
      )
    : [];
  const openGroup = groups.find(
    (g) => g.row.businessId === groupId && g.choices.length > 1,
  );
  if (status === "failed")
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          padding: 12,
        }}
      >
        <Text accessibilityLiveRegion="polite">
          Sokak haritası yüklenemedi.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={retry}
          style={{
            minHeight: 44,
            paddingHorizontal: 14,
            justifyContent: "center",
            backgroundColor: p.raised,
            borderRadius: 12,
          }}
        >
          <Text style={{ color: p.lavender, fontWeight: "600" }}>
            Yeniden dene
          </Text>
        </Pressable>
      </View>
    );
  return (
    <>
      <View
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        accessibilityRole={ready ? "image" : undefined}
        accessibilityLabel={ready ? name + " · Sokak haritası" : undefined}
        accessibilityElementsHidden={!ready}
        importantForAccessibility={ready ? "auto" : "no-hide-descendants"}
      >
        {tiles.map(({ url, top, left }) => (
          <Image
            key={url}
            accessible={false}
            source={
              Platform.OS === "web"
                ? { uri: url }
                : {
                    uri: url,
                    headers: {
                      "User-Agent": "ORZELL/1.0 (+https://orzell.app)",
                    },
                    cache: "default",
                  }
            }
            onLoad={() =>
              markLoaded((previous) =>
                previous.has(url) ? previous : new Set([...previous, url]),
              )
            }
            onError={() => fail(true)}
            style={{
              position: "absolute",
              top,
              left,
              height: 256,
              width: 256,
            }}
          />
        ))}
      </View>
      {!ready && (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: p.field,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Text accessibilityLiveRegion="polite" style={{ color: p.muted }}>
            Sokak haritası yükleniyor…
          </Text>
        </View>
      )}
      {!openGroup &&
        groups.map(({ row, left, top, choices }) => (
          <Pressable
            key={row.businessId}
            accessibilityRole="button"
            accessibilityLabel={
              choices.length > 1
                ? choices.length + " yakın işletmeyi göster"
                : row.name + " · Konumu seç"
            }
            accessibilityState={{
              selected: row.businessId === businessId,
            }}
            hitSlop={6}
            onPress={() =>
              choices.length > 1
                ? chooseGroup(row.businessId)
                : select(row.businessId)
            }
            style={{
              position: "absolute",
              left,
              top,
              marginLeft: -16,
              marginTop: -16,
              width: 32,
              height: 32,
              borderRadius: 16,
              borderWidth: 2,
              borderColor: "#fff",
              backgroundColor:
                row.businessId === businessId ? "#7124cf" : "#291c3f",
              alignItems: "center",
              justifyContent: "center",
              zIndex: row.businessId === businessId ? 2 : 1,
            }}
          >
            <Text
              style={{
                color: "#fff",
                fontSize: 14,
                fontWeight: "700",
              }}
            >
              {choices.length > 1
                ? choices.length
                : row.businessId === businessId
                  ? "●"
                  : "•"}
            </Text>
          </Pressable>
        ))}
      {openGroup && (
        <View
          accessibilityViewIsModal
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: p.surface,
            paddingHorizontal: 12,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text
              accessibilityRole="header"
              style={{ fontWeight: "600", flex: 1 }}
            >
              Yakın işletmeler
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => chooseGroup("")}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text style={{ color: p.lavender }}>Haritaya dön</Text>
            </Pressable>
          </View>
          <ScrollView nestedScrollEnabled>
            {openGroup.choices.map((item) => (
              <Pressable
                key={item.businessId}
                accessibilityRole="button"
                accessibilityState={{
                  selected: item.businessId === businessId,
                }}
                onPress={() => {
                  chooseGroup("");
                  select(item.businessId);
                }}
                style={{
                  minHeight: 48,
                  padding: 10,
                  justifyContent: "center",
                  borderRadius: 12,
                  backgroundColor:
                    item.businessId === businessId ? p.raised : p.surface,
                }}
              >
                <Text>{item.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      )}
    </>
  );
}
