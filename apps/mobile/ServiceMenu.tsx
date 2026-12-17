import { ServicePhoto } from "./ServicePhoto";
import { bookingBasket } from "@beauty-platform/types";
import { useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
import type { MvpCatalog } from "@beauty-platform/types";
import { AppText as Text, formatPrice, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";
import { groupPhoto } from "./service-photo-view";
import { menuServices, serviceFamilies } from "./service-menu-filter";

type Item = MvpCatalog["services"][number];

function Group({
  rows,
  selected,
  busy,
  onSelect,
  searching,
}: {
  rows: Item[];
  selected: string;
  busy: boolean;
  onSelect: (item: Item) => void;
  searching: boolean;
}) {
  const p = useOrzellPalette();
  const first = rows[0]!;
  const active = rows.find((row) => row.id === selected);
  const [expanded, setExpanded] = useState<boolean>();
  const [series, setSeries] = useState<string>();
  // A family with only one matching option must not require an extra
  // accordion tap. The full published name still identifies that option.
  const grouped = !!first.serviceGroup && rows.length > 1;
  const [gridWidth, setGridWidth] = useState(0);
  const twoColumns = gridWidth >= 282;
  const open = searching || (expanded ?? !!active);
  const labels = [...new Set(rows.map((row) => row.series || ""))];
  const current =
    labels.find((label) => label === series) ?? active?.series ?? labels[0];
  const options = searching
    ? rows
    : rows.filter((row) => (row.series || "") === current);
  const title = [first.serviceGroup, first.subgroup]
    .filter(Boolean)
    .join(" · ");
  const groupImage = groupPhoto(options);
  const headerImage = active ? groupPhoto(rows, active) : groupImage;
  const muted = { fontSize: 13, color: p.muted };
  const card = {
    backgroundColor: p.field,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: p.border,
    padding: 9,
    gap: 6,
    minHeight: 48,
  };
  const accent = { backgroundColor: p.raised, borderColor: p.lavender };
  function choice(row: Item) {
    const chosen = row.id === selected;
    const price =
      formatPrice(row.price, row.currency) +
      (bookingBasket.perUnit(row.measure) ? " / adet" : "");
    const duration = row.durationMinutes > 0 ? row.durationMinutes + " dk" : "";
    const detail =
      grouped &&
      row.modelName &&
      row.name.startsWith(first.serviceGroup + " · ")
        ? (row.measure?.replace(/^adet(?:$|\s*·\s*)/i, "") ?? "")
        : [row.modelName, row.measure]
            .filter((x) => x && !row.name.includes(x))
            .join(" · ");
    return (
      <Pressable
        key={row.id}
        accessibilityRole="button"
        accessibilityLabel={row.name + " hizmetini seç"}
        accessibilityHint={[row.series, detail, duration, price]
          .filter(Boolean)
          .join(" · ")}
        accessibilityState={{ selected: chosen, disabled: busy }}
        disabled={busy}
        onPress={() => onSelect(row)}
        style={[
          card,
          grouped && {
            width: twoColumns ? (gridWidth - 8) / 2 : "100%",
            padding: 8,
            gap: 7,
          },
          chosen && accent,
          busy && { opacity: 0.6 },
        ]}
      >
        {grouped && groupImage && (
          <ServicePhoto
            url={row.catalogPhotoUrl}
            name={row.name}
            fallback={
              <View
                accessible={false}
                style={{
                  width: "100%",
                  height: 100,
                  borderRadius: 12,
                  backgroundColor: p.raised,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <StudioIcon name="service" size={25} />
              </View>
            }
          />
        )}
        <View
          style={{
            flexDirection: "row",
            alignItems: grouped ? "flex-start" : "center",
            gap: 9,
          }}
        >
          {!grouped && (
            <ServicePhoto
              thumbnail
              url={row.catalogPhotoUrl}
              name={row.name}
              fallback={
                <View
                  style={{
                    width: 42,
                    height: 42,
                    marginRight: 8,
                    justifyContent: "center",
                    alignItems: "center",
                    backgroundColor: p.raised,
                    borderRadius: 10,
                  }}
                >
                  <StudioIcon name="service" size={20} />
                </View>
              }
            />
          )}
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={{ fontWeight: "600", fontSize: 15 }}>
              {grouped &&
              row.modelName &&
              row.name.startsWith(first.serviceGroup + " · ")
                ? row.modelName
                : row.name}
            </Text>
            {!!row.description?.trim() && (
              <Text numberOfLines={2} style={muted}>
                {row.description.trim()}
              </Text>
            )}
            {searching && grouped && !!row.series && (
              <Text style={muted}>{row.series}</Text>
            )}
            {!!detail && <Text style={muted}>{detail}</Text>}
            <View
              style={{
                flexDirection: grouped ? "column" : "row",
                flexWrap: "wrap",
                alignItems: grouped ? "flex-start" : "baseline",
                gap: 3,
              }}
            >
              {!!duration && (
                <Text style={[muted, { marginRight: 7 }]}>{duration}</Text>
              )}
              <Text
                style={{
                  color: p.lavender,
                  fontWeight: "600",
                  fontSize: 14,
                  flexShrink: 1,
                }}
              >
                {price}
              </Text>
            </View>
          </View>
          <View
            accessible={false}
            style={{
              width: 26,
              height: 26,
              borderRadius: 9,
              backgroundColor: p.raised,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{ color: p.lavender, fontSize: 17, fontWeight: "600" }}
            >
              {chosen ? "✓" : "+"}
            </Text>
          </View>
        </View>
      </Pressable>
    );
  }
  if (!grouped) return choice(first);
  return (
    <View style={{ gap: 8 }}>
      {searching ? (
        <Text
          accessibilityRole="header"
          style={{ color: p.muted, fontWeight: "600" }}
        >
          {title}
        </Text>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          disabled={busy}
          onPress={() => setExpanded(!open)}
          style={[
            card,
            { flexDirection: "row", alignItems: "center" },
            open && accent,
          ]}
        >
          <ServicePhoto
            thumbnail
            name={headerImage?.name ?? title}
            url={headerImage?.url}
            fallback={
              <View
                style={{
                  width: 42,
                  height: 42,
                  marginRight: 8,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: p.raised,
                  borderRadius: 10,
                }}
              >
                <StudioIcon name="service" size={20} />
              </View>
            }
          />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontWeight: "600" }}>{title}</Text>
            <Text style={muted}>
              {active
                ? [
                    "Seçili",
                    active.series,
                    active.modelName || active.name,
                    active.measure?.replace(/^adet(?:$|\s*·\s*)/i, ""),
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : rows.length + " seçenek"}
              {!active && groupImage ? " · örnek: " + groupImage.name : ""}
            </Text>
          </View>
          <Text style={{ color: p.lavender, fontSize: 19 }}>
            {open ? "−" : "+"}
          </Text>
        </Pressable>
      )}
      {open && (
        <>
          {!searching && labels.some(Boolean) && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {labels.map((label) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: current === label }}
                  disabled={busy}
                  onPress={() => setSeries(label)}
                  style={[
                    card,
                    {
                      minHeight: 44,
                      justifyContent: "center",
                      maxWidth: "100%",
                    },
                    current === label && accent,
                  ]}
                >
                  <Text style={{ fontSize: 14 }}>{label || "Standart"}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <View
            onLayout={(event) => {
              const width = event.nativeEvent.layout.width;
              if (width > 0) setGridWidth(width);
            }}
            style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
          >
            {options.map(choice)}
          </View>
        </>
      )}
    </View>
  );
}

export function ServiceMenu({
  services,
  selected,
  busy,
  onSelect,
}: {
  services: Item[];
  selected: string;
  busy: boolean;
  onSelect: (item: Item) => void;
}) {
  const p = useOrzellPalette();
  const [family, setFamily] = useState("");
  const [query, setQuery] = useState("");
  const families = serviceFamilies(services);
  const activeFamily = families.includes(family) ? family : "";
  const searching = !!query.trim();
  const visible = menuServices(services, activeFamily, query);
  const showControls =
    services.length >= 6 || families.length >= 2 || searching || !!activeFamily;
  const groups = new Map<string, Item[]>();
  for (const row of visible) {
    const key = JSON.stringify(
      row.serviceGroup
        ? [row.categoryId, row.serviceGroup, row.subgroup]
        : [row.id],
    );
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  return (
    <>
      {showControls && (
        <View style={{ gap: 8 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 12,
              minHeight: 46,
              backgroundColor: p.field,
              borderColor: p.border,
              borderWidth: 1,
              borderRadius: 14,
            }}
          >
            <StudioIcon name="discover" size={17} />
            <TextInput
              accessibilityLabel="Vitrinde hizmet, seri veya model ara"
              placeholder="Hizmet, seri veya model ara"
              placeholderTextColor={p.muted}
              value={query}
              onChangeText={setQuery}
              editable={!busy}
              maxLength={120}
              style={{ flex: 1, minHeight: 44, fontSize: 14, color: p.text }}
            />
            {!!query && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Hizmet aramasını temizle"
                disabled={busy}
                onPress={() => setQuery("")}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: p.lavender, fontSize: 20 }}>×</Text>
              </Pressable>
            )}
          </View>
          {!!families.length && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6 }}
            >
              {["", ...families].map((value) => (
                <Pressable
                  key={"family:" + value}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: activeFamily === value,
                    disabled: busy,
                  }}
                  disabled={busy}
                  onPress={() => {
                    setFamily(value);
                    setQuery("");
                  }}
                  style={{
                    minHeight: 44,
                    justifyContent: "center",
                    paddingHorizontal: 13,
                    borderRadius: 22,
                    backgroundColor:
                      activeFamily === value ? p.raised : p.field,
                    borderWidth: 1,
                    borderColor: activeFamily === value ? p.lavender : p.border,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 13,
                      color: activeFamily === value ? p.lavender : p.text,
                      fontWeight: activeFamily === value ? "600" : "400",
                    }}
                  >
                    {value || "Tüm hizmetler"}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!visible.length && (
            <Text accessibilityLiveRegion="polite" style={{ color: p.muted }}>
              Eşleşen yayımlanmış hizmet bulunamadı.
            </Text>
          )}
        </View>
      )}
      {Array.from(groups, ([key, rows]) => (
        <Group
          key={key}
          rows={rows}
          selected={selected}
          busy={busy}
          onSelect={onSelect}
          searching={searching}
        />
      ))}
    </>
  );
}
