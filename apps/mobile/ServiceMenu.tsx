import { ServicePhoto } from "./ServicePhoto";
import { bookingBasket } from "@beauty-platform/types";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpCatalog } from "@beauty-platform/types";
import { AppText as Text, formatPrice, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

type Item = MvpCatalog["services"][number];

function Group({
  rows,
  selected,
  busy,
  onSelect,
}: {
  rows: Item[];
  selected: string;
  busy: boolean;
  onSelect: (item: Item) => void;
}) {
  const p = useOrzellPalette();
  const first = rows[0]!;
  const active = rows.find((row) => row.id === selected);
  const [expanded, setExpanded] = useState<boolean>();
  const [series, setSeries] = useState<string>();
  const grouped = !!first.serviceGroup;
  const open = expanded ?? !!active;
  const labels = [...new Set(rows.map((row) => row.series || ""))];
  const current =
    labels.find((label) => label === series) ?? active?.series ?? labels[0];
  const options = rows.filter((row) => (row.series || "") === current);
  const title = [first.serviceGroup, first.subgroup]
    .filter(Boolean)
    .join(" · ");
  const muted = { fontSize: 13, color: p.muted };
  const card = {
    backgroundColor: p.field,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: p.border,
    padding: 11,
    gap: 8,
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
        accessibilityHint={[detail, duration, price]
          .filter(Boolean)
          .join(" · ")}
        accessibilityState={{ selected: chosen, disabled: busy }}
        disabled={busy}
        onPress={() => onSelect(row)}
        style={[
          card,
          grouped && { flexBasis: 132, flexGrow: 1 },
          chosen && accent,
          busy && { opacity: 0.6 },
        ]}
      >
        <ServicePhoto url={row.catalogPhotoUrl} name={row.name} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {!grouped && <StudioIcon name="service" size={18} />}
          <Text style={{ flex: 1, fontWeight: "600" }}>
            {grouped &&
            row.modelName &&
            row.name.startsWith(first.serviceGroup + " · ")
              ? row.modelName
              : row.name}
          </Text>
          <Text style={{ color: p.lavender, fontSize: 17 }}>
            {chosen ? "✓" : "+"}
          </Text>
        </View>
        {!!row.description?.trim() && (
          <Text numberOfLines={2} style={muted}>
            {row.description.trim()}
          </Text>
        )}
        {!!detail && <Text style={muted}>{detail}</Text>}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            justifyContent: "space-between",
            gap: 5,
          }}
        >
          {!!duration && <Text style={muted}>{duration}</Text>}
          <Text
            style={{
              fontSize: 14,
              fontWeight: "600",
              color: p.lavender,
              flexShrink: 1,
            }}
          >
            {price}
          </Text>
        </View>
      </Pressable>
    );
  }
  if (!grouped) return choice(first);
  return (
    <View style={{ gap: 8 }}>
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
        <StudioIcon name="service" size={19} />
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
          </Text>
        </View>
        <Text style={{ color: p.lavender, fontSize: 19 }}>
          {open ? "−" : "+"}
        </Text>
      </Pressable>
      {open && (
        <>
          {labels.some(Boolean) && (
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
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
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
  const groups = new Map<string, Item[]>();
  for (const row of services) {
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
      {Array.from(groups, ([key, rows]) => (
        <Group
          key={key}
          rows={rows}
          selected={selected}
          busy={busy}
          onSelect={onSelect}
        />
      ))}
    </>
  );
}
