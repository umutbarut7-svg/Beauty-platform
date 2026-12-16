import { useState, type ReactNode } from "react";
import { Image, Linking, Pressable, View } from "react-native";
import { storefront, type MvpCatalog } from "@beauty-platform/types";
import { StudioIcon } from "./StudioIcon";
import { ExpertPortfolio } from "./ExpertPortfolio";
import { AppText as Text, useOrzellPalette } from "./ui";

type Venue = storefront.Storefront & {
  businessId: string;
  city?: string | null;
  district?: string | null;
  description?: string | null;
  professionals: readonly {
    id: string;
    title?: string | null;
    portfolioLinks?: string[];
  }[];
};
export function StorefrontHeader({
  catalog,
  venue,
  score,
  busy,
}: {
  catalog: MvpCatalog;
  venue: Venue | undefined;
  score: ReactNode;
  busy: boolean;
}) {
  const p = useOrzellPalette();
  const [panel, setPanel] = useState<"team" | "about" | null>(null);
  const [failed, setFailed] = useState(false);
  const [missing, setMissing] = useState("");
  const match = venue?.businessId === catalog.id ? venue : undefined;
  const location =
    [match?.district, match?.city].filter(Boolean).join(" · ") ||
    [...new Set(catalog.locations.map((l) => l.city).filter(Boolean))].join(
      " · ",
    );
  const route = match?.point ? storefront.directions(match.point) : null;
  const cover = storefront.storefront(catalog).cover ?? match?.cover;
  const description = catalog.description?.trim() || match?.description;
  const action = {
    flexGrow: 1,
    flexBasis: 86,
    minHeight: 48,
    borderWidth: 1,
    borderColor: p.border,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    padding: 6,
    gap: 3,
    backgroundColor: p.field,
  } as const;
  const small = { fontSize: 13, color: p.muted };
  function tab(key: "team" | "about", name: string, icon: string) {
    const active = panel === key;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: active }}
        disabled={busy}
        onPress={() => setPanel(active ? null : key)}
        style={[
          action,
          active && { backgroundColor: p.raised, borderColor: p.lavender },
        ]}
      >
        <StudioIcon name={icon} size={18} />
        <Text style={{ fontSize: 13 }}>{name}</Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 10 }}>
      {cover && missing !== cover && (
        <Image
          source={{ uri: cover }}
          accessibilityLabel={catalog.name}
          onError={() => setMissing(cover)}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          style={{
            width: "100%",
            aspectRatio: 1.85,
            maxHeight: 330,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: p.border,
            backgroundColor: p.field,
          }}
        />
      )}
      <Text
        accessibilityRole="header"
        style={{ fontSize: 26, fontWeight: "600" }}
      >
        {catalog.name}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {catalog.isVerified && (
          <Text style={{ ...small, color: p.lavender }}>
            ✓ Doğrulanmış işletme
          </Text>
        )}
        {!!location && <Text style={small}>{location}</Text>}
      </View>
      {score}
      <View style={{ flexDirection: "row", gap: 7, flexWrap: "wrap" }}>
        {!!catalog.staff.length && tab("team", "Uzmanlar", "customers")}
        {!!description && tab("about", "Hakkında", "workspace")}
        {route && (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel="Google Haritalar’da yol tarifi"
            disabled={busy}
            onPress={() => {
              setFailed(false);
              void Linking.openURL(route).catch(() => setFailed(true));
            }}
            style={action}
          >
            <StudioIcon name="discover" size={18} />
            <Text style={{ fontSize: 13 }}>Yol tarifi ↗</Text>
          </Pressable>
        )}
      </View>
      {failed && (
        <Text accessibilityRole="alert" style={small}>
          Yol tarifi açılamadı. Tekrar deneyebilirsin.
        </Text>
      )}
      {panel === "about" && <Text>{description}</Text>}
      {panel === "team" &&
        catalog.staff.map((person) => {
          const expert = match?.professionals.find((x) => x.id === person.id);
          return (
            <View
              key={person.id}
              style={{
                gap: 5,
                padding: 10,
                borderRadius: 14,
                backgroundColor: p.field,
              }}
            >
              <Text style={{ fontWeight: "600" }}>{person.displayName}</Text>
              {!!expert?.title && <Text style={small}>{expert.title}</Text>}
              {!!expert?.portfolioLinks?.length && (
                <ExpertPortfolio
                  name={person.displayName}
                  links={expert.portfolioLinks}
                />
              )}
            </View>
          );
        })}
    </View>
  );
}
