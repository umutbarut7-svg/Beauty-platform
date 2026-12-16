import { useState } from "react";
import { Image, Pressable, ScrollView, TextInput, View } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";
import { region, orzellScore } from "./discovery-view";
import type { LocalPage, LocalVenue } from "./local-venues";

function VenueCard({
  item,
  busy,
  open,
}: {
  item: LocalVenue;
  busy: boolean;
  open: (item: LocalVenue) => void;
}) {
  const p = useOrzellPalette();
  const [failed, setFailed] = useState("");
  const score = orzellScore(item.rating);
  return (
    <Pressable
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={item.name + " · " + region(item) + " · Vitrini aç"}
      onPress={() => open(item)}
      style={{
        width: 214,
        marginRight: 10,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: p.border,
        backgroundColor: p.surface,
        overflow: "hidden",
      }}
    >
      {item.cover && failed !== item.cover ? (
        <Image
          accessible={false}
          source={{ uri: item.cover }}
          resizeMode="cover"
          onError={() => setFailed(item.cover!)}
          style={{ width: "100%", height: 108 }}
        />
      ) : (
        <View
          style={{
            height: 108,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: p.raised,
          }}
        >
          <Text style={{ color: p.lavender, fontSize: 28, fontWeight: "700" }}>
            {item.name.trim().slice(0, 2).toLocaleUpperCase("tr")}
          </Text>
        </View>
      )}
      <View style={{ padding: 12 }}>
        <Text numberOfLines={1} style={{ fontWeight: "700", fontSize: 16 }}>
          {item.name}
        </Text>
        <Text
          numberOfLines={1}
          style={{ color: p.muted, fontSize: 13, marginVertical: 4 }}
        >
          {region(item)}
        </Text>
        <Text style={{ color: p.lavender, fontWeight: "600" }}>
          {score
            ? "★ " +
              score.average.toFixed(1).replace(".", ",") +
              " (" +
              score.count +
              ")   "
            : ""}
          Vitrini aç ›
        </Text>
      </View>
    </Pressable>
  );
}

export type AreaProps = {
  page: LocalPage | undefined;
  find: (city: string, district: string) => void;
  open: (item: LocalVenue) => void;
};
export function LocalVenues({
  page,
  find,
  open,
  busy,
}: AreaProps & { busy: boolean }) {
  const p = useOrzellPalette();
  const [city, setCity] = useState(page?.city ?? "");
  const [district, setDistrict] = useState(page?.district ?? "");
  const current =
    page && page.city === city.trim() && page.district === district.trim()
      ? page
      : undefined;
  const disabled = busy || !city.trim();
  const submit = () => {
    if (!disabled) find(city.trim(), district.trim());
  };
  const field = {
    minHeight: 46,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    marginRight: 6,
    borderRadius: 14,
    borderColor: p.border,
    borderWidth: 1,
    backgroundColor: p.field,
    color: p.text,
    fontSize: 15,
  };
  return (
    <View style={{ marginVertical: 10 }}>
      <Text style={{ fontWeight: "700", fontSize: 19, marginBottom: 10 }}>
        Bölgendeki işletmeler
      </Text>
      <View style={{ flexDirection: "row" }}>
        <TextInput
          accessibilityLabel="İşletme şehri"
          placeholder="Şehir"
          placeholderTextColor={p.muted}
          autoCorrect={false}
          maxLength={100}
          editable={!busy}
          value={city}
          onChangeText={setCity}
          onSubmitEditing={submit}
          style={field}
        />
        <TextInput
          accessibilityLabel="İlçe (isteğe bağlı)"
          placeholder="İlçe"
          placeholderTextColor={p.muted}
          autoCorrect={false}
          maxLength={100}
          editable={!busy}
          value={district}
          onChangeText={setDistrict}
          onSubmitEditing={submit}
          style={field}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Bölgedeki işletmeleri bul"
          disabled={disabled}
          onPress={submit}
          style={{
            minWidth: 54,
            borderRadius: 14,
            backgroundColor: p.primary,
            opacity: disabled ? 0.6 : 1,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ color: "#fff", fontWeight: "700" }}>Bul</Text>
        </Pressable>
      </View>
      {current &&
        (current.items.length ? (
          <ScrollView
            key={JSON.stringify([city, district])}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ marginTop: 12 }}
          >
            {current.items.map((item) => (
              <VenueCard
                key={item.businessId}
                item={item}
                busy={busy}
                open={open}
              />
            ))}
          </ScrollView>
        ) : (
          <Text style={{ marginTop: 8, color: p.muted }}>
            Bu bölgede işletme bulunamadı. Başka bir bölge dene.
          </Text>
        ))}
    </View>
  );
}
