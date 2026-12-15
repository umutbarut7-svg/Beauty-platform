import { useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpCatalog } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { ServiceChoice } from "./ServiceChoice";

type Item = MvpCatalog["services"][number];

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
  const colors = useOrzellPalette();
  const groups = new Map<string, Item[]>();
  for (const row of services) {
    const key = row.serviceGroup
      ? JSON.stringify([
          row.categoryId,
          row.serviceGroup,
          row.subgroup,
          row.series,
        ])
      : row.id;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  const [expanded, setExpanded] = useState<string | null>(null);
  return (
    <>
      {Array.from(groups, ([key, rows]) => {
        const first = rows[0];
        if (!first) return null;
        const choice = (row: Item) => (
          <ServiceChoice
            key={row.id}
            service={row}
            label={row.name + " hizmetini seç"}
            selected={selected === row.id}
            disabled={busy}
            onPress={() => onSelect(row)}
          />
        );
        if (!first.serviceGroup) return choice(first);
        const active = rows.some((row) => row.id === selected);
        const open = expanded === key || active || groups.size === 1;
        return (
          <View key={key} style={{ gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              disabled={busy || active || groups.size === 1}
              onPress={() => setExpanded(open ? null : key)}
              style={{
                padding: 14,
                borderRadius: 16,
                borderWidth: 1,
                borderColor: open ? colors.lavender : colors.border,
                backgroundColor: colors.raised,
              }}
            >
              <Text style={{ fontWeight: "600", color: colors.text }}>
                {[first.serviceGroup, first.subgroup, first.series]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
              <Text style={{ color: colors.lavender }}>
                {rows.length} model {open ? "" : "›"}
              </Text>
            </Pressable>
            {open && rows.map(choice)}
          </View>
        );
      })}
    </>
  );
}
