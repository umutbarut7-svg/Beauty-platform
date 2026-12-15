import { useState } from "react";
import { Image, Linking, Platform, Pressable, View } from "react-native";
import { storefront } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

type Point = NonNullable<storefront.Storefront["point"]>;

export function StreetDetail({ point, name }: { point: Point; name: string }) {
  const p = useOrzellPalette();
  const [expanded, toggle] = useState(false);
  const [error, fail] = useState(false);
  const [width, resize] = useState(0);
  const [zoom, setZoom] = useState(16);
  const [linkError, linkFail] = useState(false);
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
            () => toggle(!expanded),
          )}
        {action("Yol tarifi ↗", () => visit(route), false, true)}
      </View>
      {expanded &&
        (error ? (
          action("Harita yüklenemedi · Yeniden dene", () => fail(false))
        ) : (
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
              accessible
              accessibilityLabel={name + " · Sokak haritası"}
              accessibilityRole="image"
            >
              {storefront
                .streetTiles(point, width, zoom)
                .map(({ url, top, left }) => (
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
              <View
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  marginLeft: -11,
                  marginTop: -11,
                  width: 22,
                  height: 22,
                  borderRadius: 11,
                  borderWidth: 3,
                  borderColor: "#fff",
                  backgroundColor: "#7124cf",
                }}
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
        ))}
      {linkError && <Text accessibilityRole="alert">Bağlantı açılamadı.</Text>}
    </View>
  );
}
