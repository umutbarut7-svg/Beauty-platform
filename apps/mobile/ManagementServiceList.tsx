import { ServicePhoto } from "./ServicePhoto";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  bookingBasket,
  type businessManagement as m,
} from "@beauty-platform/types";
import { managementServiceGroups } from "./service-management-view";
import { AppText as Text, formatPrice, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

export function ManagementServiceList({
  rows,
  categories,
  selected,
  busy,
  choose,
}: {
  rows: m.Service[];
  categories: m.Category[];
  selected: string;
  busy: boolean;
  choose: (row: m.Service) => void;
}) {
  const p = useOrzellPalette();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>();
  const groups = managementServiceGroups(rows, query);
  const open =
    expanded === undefined
      ? groups.find((g) => g.grouped && g.rows.some((r) => r.id === selected))
          ?.key
      : expanded;
  const card = {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: p.border,
    backgroundColor: p.field,
    padding: 10,
    gap: 6,
  } as const;
  const active = {
    borderColor: p.lavender,
    backgroundColor: p.raised,
  } as const;
  const muted = { fontSize: 12, color: p.muted } as const;
  function option(row: m.Service, grouped: boolean) {
    return (
      <Pressable
        key={row.id}
        accessibilityRole="button"
        accessibilityLabel={`${row.name} hizmetini düzenle`}
        accessibilityState={{ selected: row.id === selected, disabled: busy }}
        disabled={busy}
        onPress={() => choose(row)}
        style={[
          card,
          grouped && { flexGrow: 1, flexBasis: 130 },
          row.id === selected && active,
        ]}
      >
        <ServicePhoto url={row.catalogPhotoUrl} name={row.name} />
        <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
          <Text style={{ flex: 1, fontWeight: "600" }}>
            {grouped ? row.modelName || row.name : row.name}
          </Text>
          {row.id === selected && <Text style={{ color: p.lavender }}>✓</Text>}
        </View>
        {!!row.measure && <Text style={muted}>{row.measure}</Text>}
        <Text style={{ color: p.lavender, fontWeight: "600" }}>
          {formatPrice(row.price, row.currency)}
          {bookingBasket.perUnit(row.measure) ? " / adet" : ""}
        </Text>
        <Text style={muted}>
          {row.durationMinutes} dk ·{" "}
          {!row.isActive
            ? "Pasif"
            : row.isBookable
              ? "Randevuya açık"
              : "Randevuya kapalı"}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {rows.length > 0 && (
        <TextInput
          accessibilityLabel="Hizmet, seri veya model ara"
          placeholder="Hizmet, seri veya model ara"
          placeholderTextColor={p.muted}
          editable={!busy}
          value={query}
          onChangeText={(value) => {
            setQuery(value);
            setExpanded(undefined);
          }}
          maxLength={120}
          style={{ ...card, minHeight: 48, color: p.text }}
        />
      )}
      {!!query.trim() && !groups.length && (
        <Text style={muted}>Bu aramaya uygun hizmet bulunamadı.</Text>
      )}
      {groups.map((group) => {
        const category = categories.find(
          (c) => c.id === group.categoryId,
        )?.name;
        const isOpen =
          open === group.key || (!!query.trim() && expanded === undefined);
        const series = [...new Set(group.rows.map((r) => r.series || ""))];
        if (!group.grouped) return option(group.rows[0]!, false);
        return (
          <View key={group.key} style={{ gap: 7 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen, disabled: busy }}
              disabled={busy}
              onPress={() => setExpanded(isOpen ? null : group.key)}
              style={[
                card,
                { flexDirection: "row", alignItems: "center", minHeight: 48 },
                isOpen && active,
              ]}
            >
              <StudioIcon name="service" size={20} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text style={{ fontWeight: "600" }}>{group.title}</Text>
                <Text style={muted}>
                  {[category, group.rows.length + " model"]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              <Text style={{ color: p.lavender, fontSize: 19 }}>
                {isOpen ? "−" : "›"}
              </Text>
            </Pressable>
            {isOpen &&
              series.map((label) => (
                <View key={JSON.stringify(label)} style={{ gap: 6 }}>
                  {!!label && (
                    <Text
                      style={{
                        fontSize: 14,
                        color: p.lavender,
                        fontWeight: "600",
                      }}
                    >
                      {label}
                    </Text>
                  )}
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}
                  >
                    {group.rows
                      .filter((r) => (r.series || "") === label)
                      .map((row) => option(row, true))}
                  </View>
                </View>
              ))}
          </View>
        );
      })}
    </View>
  );
}
