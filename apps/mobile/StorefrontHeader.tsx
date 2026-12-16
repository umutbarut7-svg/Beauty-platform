import { useState, type ReactNode } from "react";
import { Image, Linking, Pressable, View } from "react-native";
import {
  customerPanel,
  googlePlaces,
  portfolio,
  storefront,
  type MvpCatalog,
} from "@beauty-platform/types";
import { StudioIcon } from "./StudioIcon";
import { ExpertPortfolio } from "./ExpertPortfolio";
import { orzellScore } from "./discovery-view";
import { AppText as Text, useOrzellPalette } from "./ui";

type Venue = storefront.Storefront & {
  businessId: string;
  city?: string | null;
  district?: string | null;
  description?: string | null;
  rating?: unknown;
  googleRating?: unknown;
  professionals: readonly {
    id: string;
    title?: string | null;
    portfolioLinks?: string[];
    staffRating?: { average: number; count: number };
  }[];
};
export function StorefrontHeader({
  catalog,
  venue,
  reviews,
  busy,
  onChooseExpert,
}: {
  catalog: MvpCatalog;
  venue: Venue | undefined;
  reviews?: ReactNode;
  busy: boolean;
  onChooseExpert?: (id: string) => void;
}) {
  const p = useOrzellPalette();
  const [panel, setPanel] = useState<
    "team" | "portfolio" | "reviews" | "about" | null
  >(null);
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
  const orzell = orzellScore(match?.rating);
  const google = googlePlaces.parseGoogleRating(match?.googleRating);
  const portfolios = catalog.staff.flatMap((person) => {
    const expert = match?.professionals.find((x) => x.id === person.id);
    return portfolio.samples(expert?.portfolioLinks).length
      ? [{ person, expert }]
      : [];
  });
  const action = {
    flexGrow: 1,
    flexBasis: 68,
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
  function tab(
    key: "team" | "portfolio" | "reviews" | "about",
    name: string,
    icon: string,
  ) {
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
            minHeight: 144,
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
        {!!location && (
          <Text style={small}>
            {catalog.isVerified ? " · " : ""}
            {location}
          </Text>
        )}
      </View>
      {(orzell || google) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
          {orzell && (
            <Text style={{ ...small, color: p.lavender }}>
              ORZELL ★ {orzell.average.toFixed(1).replace(".", ",")} (
              {orzell.count})
            </Text>
          )}
          {google && (
            <Text style={small}>{googlePlaces.googleRatingLabel(google)}</Text>
          )}
        </View>
      )}
      <View style={{ flexDirection: "row", gap: 7, flexWrap: "wrap" }}>
        {!!catalog.staff.length && tab("team", "Uzmanlar", "customers")}
        {!!portfolios.length && tab("portfolio", "Portföy", "passport")}
        {(orzell || google || reviews) && tab("reviews", "Puanlar", "insights")}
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
      {!!description && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: panel === "about" }}
          disabled={busy}
          onPress={() => setPanel(panel === "about" ? null : "about")}
          style={{
            minHeight: 44,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text style={small}>İşletme hakkında</Text>
          <Text style={{ color: p.lavender }}>
            {panel === "about" ? "−" : "+"}
          </Text>
        </Pressable>
      )}
      {panel === "about" && <Text>{description}</Text>}
      {panel === "reviews" && (
        <View
          style={{
            gap: 6,
            padding: 10,
            borderRadius: 14,
            backgroundColor: p.field,
          }}
        >
          {orzell && (
            <Text style={{ fontWeight: "600" }}>
              ORZELL · {orzell.average.toFixed(1).replace(".", ",")} / 5 ·{" "}
              {orzell.count} değerlendirme
            </Text>
          )}
          {!orzell && !google && (
            <Text style={small}>Henüz yayınlanmış işletme puanı yok.</Text>
          )}
          {reviews}
        </View>
      )}
      {panel === "portfolio" &&
        portfolios.map(({ person, expert }) => (
          <ExpertPortfolio
            key={person.id}
            name={person.displayName}
            links={expert?.portfolioLinks}
            initiallyOpen
          />
        ))}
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
              {orzellScore(expert?.staffRating) && expert?.staffRating && (
                <Text style={small}>
                  {customerPanel.staffRatingLabel(expert.staffRating)}
                </Text>
              )}
              {onChooseExpert && person.services.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    person.displayName + " ile rezervasyona devam et"
                  }
                  disabled={busy}
                  onPress={() => onChooseExpert(person.id)}
                  style={{ minHeight: 44, justifyContent: "center" }}
                >
                  <Text style={{ color: p.lavender, fontWeight: "600" }}>
                    Uzmanı seç ›
                  </Text>
                </Pressable>
              )}
            </View>
          );
        })}
    </View>
  );
}
