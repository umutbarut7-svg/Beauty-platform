import { useEffect, useState } from "react";
import { Image, Pressable, ScrollView, TextInput, View } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";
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
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        width: 306,
        maxWidth: "100%",
        minHeight: 110,
        padding: 6,
        marginRight: 10,
        gap: 11,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: p.border,
        backgroundColor: p.surface,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      {item.cover && failed !== item.cover ? (
        <Image
          accessible={false}
          source={{ uri: item.cover }}
          resizeMode="cover"
          onError={() => setFailed(item.cover!)}
          style={{ width: 112, height: 96, borderRadius: 12 }}
        />
      ) : (
        <View
          style={{
            width: 112,
            height: 96,
            borderRadius: 12,
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            backgroundColor: p.raised,
          }}
          accessible={false}
        >
          <StudioIcon name="workspace" size={25} />
          <Text style={{ color: p.lavender, fontSize: 16, fontWeight: "700" }}>
            {item.name.trim().slice(0, 2).toLocaleUpperCase("tr")}
          </Text>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
        <Text numberOfLines={2} style={{ fontWeight: "700", fontSize: 15 }}>
          {item.name}
        </Text>
        <Text numberOfLines={1} style={{ color: p.muted, fontSize: 12 }}>
          {region(item)}
        </Text>
        {score && (
          <Text style={{ color: p.lavender, fontWeight: "600", fontSize: 12 }}>
            {"★ " +
              score.average.toFixed(1).replace(".", ",") +
              " (" +
              score.count +
              ")"}
          </Text>
        )}
        <Text style={{ color: p.lavender, fontWeight: "600", fontSize: 12 }}>
          Vitrini aç
        </Text>
      </View>
      <Text style={{ color: p.lavender, fontSize: 20, paddingRight: 4 }}>
        ›
      </Text>
    </Pressable>
  );
}

export type AreaProps = {
  page: LocalPage | undefined;
  find: (city: string, district: string) => void;
  open: (item: LocalVenue) => void;
  onMap?: () => void;
};
export function LocalVenues({
  page,
  find,
  open,
  onMap,
  busy,
}: AreaProps & { busy: boolean }) {
  const p = useOrzellPalette();
  const [city, setCity] = useState(page?.city ?? "");
  const [district, setDistrict] = useState(page?.district ?? "");
  const [editing, setEditing] = useState(false);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (!busy) setSearching(false);
  }, [busy]);
  const disabled = busy || !city.trim();
  const submit = () => {
    if (!disabled && editing) {
      setSearching(true);
      find(city.trim(), district.trim());
      setEditing(false);
    }
  };
  const field = {
    minHeight: 46,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    borderRadius: 13,
    borderColor: p.border,
    borderWidth: 1,
    backgroundColor: p.field,
    color: p.text,
    fontSize: 15,
  };
  return (
    <View style={{ marginTop: 4, marginBottom: 10, gap: 9 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Text
          accessibilityRole="header"
          style={{ flex: 1, fontWeight: "700", fontSize: 18 }}
        >
          {page ? "Bölgendeki işletmeler" : "İşletmeleri keşfet"}
        </Text>
        {(page || editing) && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              editing
                ? "Bölge seçimini kapat"
                : page
                  ? "Bölgeyi değiştir"
                  : "Bölge seç"
            }
            accessibilityState={{ expanded: editing }}
            disabled={busy}
            onPress={() => {
              if (!editing) {
                setCity(page?.city ?? city);
                setDistrict(page?.district ?? district);
              }
              setEditing(!editing);
            }}
            style={{
              minHeight: 44,
              justifyContent: "center",
              paddingHorizontal: 5,
            }}
          >
            <Text
              style={{ color: p.lavender, fontWeight: "600", fontSize: 13 }}
            >
              {editing ? "Kapat" : page ? "Değiştir" : "Bölge seç ›"}
            </Text>
          </Pressable>
        )}
      </View>
      {editing ? (
        <View style={{ flexDirection: "row", gap: 6 }}>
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
              borderRadius: 13,
              backgroundColor: p.primary,
              opacity: disabled ? 0.6 : 1,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ color: "#fff", fontWeight: "700" }}>Bul</Text>
          </Pressable>
        </View>
      ) : !page && !searching ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="İl veya ilçe seçerek işletme keşfet"
          disabled={busy}
          onPress={() => setEditing(true)}
          style={{
            minHeight: 66,
            flexDirection: "row",
            alignItems: "center",
            gap: 12,
            padding: 12,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: p.border,
            backgroundColor: p.surface,
          }}
        >
          <StudioIcon name="discover" size={24} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontWeight: "600", fontSize: 15 }}>
              İl veya ilçe seç
            </Text>
            <Text style={{ color: p.muted, fontSize: 12 }}>
              Konum izni gerekmez
            </Text>
          </View>
          <Text style={{ color: p.lavender, fontSize: 20 }}>›</Text>
        </Pressable>
      ) : null}
      {page && (
        <>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ flex: 1, color: p.muted, fontSize: 12 }}>
              {[page.district, page.city].filter(Boolean).join(" · ")}
            </Text>
            {onMap && page.items.some((item) => !!item.point) && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Seçtiğim bölgedeki işletmeleri haritada gör"
                disabled={busy}
                onPress={onMap}
                style={{
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <StudioIcon name="discover" size={16} />
                <Text
                  style={{ color: p.lavender, fontWeight: "600", fontSize: 13 }}
                >
                  Haritada gör
                </Text>
              </Pressable>
            )}
          </View>
          {page.items.length ? (
            <ScrollView
              key={JSON.stringify([page.city, page.district])}
              horizontal
              showsHorizontalScrollIndicator={false}
            >
              {page.items.map((item) => (
                <VenueCard
                  key={item.businessId}
                  item={item}
                  busy={busy}
                  open={open}
                />
              ))}
            </ScrollView>
          ) : (
            <Text style={{ color: p.muted }}>
              Bu bölgede işletme bulunamadı. Başka bir bölge dene.
            </Text>
          )}
        </>
      )}
      {searching && busy && !page && !editing && (
        <Text accessibilityLiveRegion="polite" style={{ color: p.muted }}>
          İşletmeler yükleniyor…
        </Text>
      )}
    </View>
  );
}
