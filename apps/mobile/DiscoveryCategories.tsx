import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { discoveryCategories, type MvpApiClient } from "@beauty-platform/types";

import { AppText as Text, createThemedStyles } from "./ui";

type DiscoveryCategory = discoveryCategories.DiscoveryCategory;
type DiscoveryCategoryFilter = discoveryCategories.DiscoveryCategoryFilter;

export function DiscoveryCategories({
  api,
  busy,
  run,
  filter,
  onChoose,
  onClear,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  filter: DiscoveryCategoryFilter | null;
  onChoose: (filter: DiscoveryCategoryFilter) => Promise<void>;
  onClear: () => void;
}) {
  const styles = useStyles();
  const [categories, setCategories] = useState<DiscoveryCategory[] | null>(
    null,
  );
  const [expanded, setExpanded] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const category = categories?.find(({ id }) => id === selectedId);

  async function open() {
    if (!categories)
      setCategories(
        discoveryCategories.parseDiscoveryCategories(
          await api.request<unknown>("/categories/discovery"),
        ),
      );
    setExpanded(true);
  }

  const action = (label: string, onPress: () => void, selected?: boolean) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={[styles.action, selected && styles.selected]}
    >
      <Text>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.group}>
      {action(expanded ? "Kategorileri kapat" : "Kategorilere göz at", () => {
        if (expanded) setExpanded(false);
        else void run(open);
      })}
      {filter && action(filter.label + " · Filtreyi kaldır", onClear, true)}
      {expanded && (
        <>
          {categories?.length === 0 && (
            <Text>Şu anda gösterilecek kategori yok.</Text>
          )}
          <View style={styles.row}>
            {categories?.map((item) => (
              <View key={item.id}>
                {action(
                  item.name,
                  () => setSelectedId(item.id),
                  item.id === selectedId,
                )}
              </View>
            ))}
          </View>
          {category && (
            <View style={styles.group}>
              {!!category.subcategories.length && (
                <Text accessibilityRole="header">Alt kategoriler</Text>
              )}
              {category.subcategories.map((item) => (
                <View key={item.id}>
                  {action(item.name, () => {
                    setExpanded(false);
                    void run(() =>
                      onChoose({
                        label: item.name,
                        field: "subcategoryId",
                        id: item.id,
                      }),
                    );
                  })}
                </View>
              ))}
              {!!category.serviceTypes.length && (
                <Text accessibilityRole="header">Hizmet türleri</Text>
              )}
              {category.serviceTypes.map((item) => {
                const subcategory = category.subcategories.find(
                  ({ id }) => id === item.subcategoryId,
                );
                const label = subcategory
                  ? `${item.name} · ${subcategory.name}`
                  : item.name;
                return (
                  <View key={item.id}>
                    {action(label, () => {
                      setExpanded(false);
                      void run(() =>
                        onChoose({
                          label,
                          field: "serviceTypeId",
                          id: item.id,
                        }),
                      );
                    })}
                  </View>
                );
              })}
              {!category.subcategories.length &&
                !category.serviceTypes.length && (
                  <Text>Bu kategoride listelenen hizmet türü yok.</Text>
                )}
            </View>
          )}
        </>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    group: { gap: 8 },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    action: {
      minHeight: 44,
      justifyContent: "center",
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      paddingHorizontal: 12,
    },
    selected: {
      borderColor: palette.lavender,
      backgroundColor: palette.raised,
    },
  }),
);
