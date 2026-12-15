import { StudioIcon } from "./StudioIcon";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import {
  storefront,
  discoveryCategories,
  type MvpApiClient,
} from "@beauty-platform/types";

import { AppText as Text, createThemedStyles } from "./ui";

type DiscoveryCategory = discoveryCategories.DiscoveryCategory;
type DiscoveryCategoryFilter = discoveryCategories.DiscoveryCategoryFilter;

export function DiscoveryCategories({
  autoOpen = false,
  initialSector,
  api,
  busy,
  run,
  filter,
  onChoose,
  onClear,
}: {
  autoOpen?: boolean;
  initialSector?: number;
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

  const [failed, setFailed] = useState(false);
  const [requested, setRequested] = useState(false);
  const [closed, setClosed] = useState(false);
  const visible = expanded || (autoOpen && !closed);
  useEffect(() => {
    if (!visible || categories || failed) return;
    let current = true;
    void Promise.resolve().then(async () => {
      if (!current) return;
      setRequested(true);
      try {
        const data = discoveryCategories.parseDiscoveryCategories(
          await api.request<unknown>("/categories/discovery"),
        );
        if (current) {
          setCategories(data);
          if (initialSector !== undefined) {
            const choices = data.filter(
              (x) => storefront.sectorPosition(x.name) === initialSector,
            );
            if (choices.length === 1) setSelectedId(choices[0]!.id);
          }
        }
      } catch {
        if (current) setFailed(true);
      } finally {
        if (current) setRequested(false);
      }
    });
    return () => {
      current = false;
    };
  }, [visible, api, categories, failed, initialSector]);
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
      {failed ? (
        action("Kategorileri yeniden yükle", () => {
          setFailed(false);
          setExpanded(true);
        })
      ) : !visible ? (
        action("Kategorilere göz at", () => setExpanded(true))
      ) : requested ? (
        <Text>Kategoriler yükleniyor…</Text>
      ) : null}
      {filter && action(filter.label + " · Filtreyi kaldır", onClear, true)}
      {visible && (
        <>
          {categories?.length === 0 && (
            <Text>Şu anda gösterilecek kategori yok.</Text>
          )}
          <View style={styles.row}>
            {categories?.map((item) => (
              <Pressable
                key={item.id}
                disabled={busy}
                accessibilityRole="button"
                accessibilityLabel={item.name}
                accessibilityState={{
                  selected: item.id === selectedId,
                  disabled: busy,
                }}
                style={[
                  styles.action,
                  styles.tile,
                  item.id === selectedId && styles.selected,
                ]}
                onPress={() =>
                  setSelectedId(item.id === selectedId ? "" : item.id)
                }
              >
                {storefront.sectorPosition(item.name) !== null ? (
                  <View
                    style={{
                      width: "100%",
                      aspectRatio: 1.25,
                      overflow: "hidden",
                      borderRadius: 10,
                    }}
                  >
                    <Image
                      // eslint-disable-next-line @typescript-eslint/no-require-imports
                      source={require("./assets/sectors.jpg")}
                      accessible={false}
                      style={{
                        width: "300%",
                        height: "100%",
                        left:
                          storefront.sectorPosition(item.name) === 0
                            ? "0%"
                            : storefront.sectorPosition(item.name) === 1
                              ? "-100%"
                              : "-200%",
                      }}
                    />
                  </View>
                ) : (
                  <StudioIcon
                    name={
                      /spor/i.test(item.name)
                        ? "sport"
                        : /sağlık/iu.test(item.name.toLocaleLowerCase("tr"))
                          ? "health"
                          : "service"
                    }
                  />
                )}
                <Text style={styles.category}>{item.name}</Text>
              </Pressable>
            ))}
          </View>
          {categories &&
            action("Kategorileri kapat", () => {
              setExpanded(false);
              setClosed(true);
            })}
          {category && (
            <View style={styles.group}>
              {!!category.subcategories.length && (
                <Text accessibilityRole="header">Alt kategoriler</Text>
              )}
              {category.subcategories.map((item) => (
                <View key={item.id}>
                  {action(item.name, () => {
                    setExpanded(false);
                    setClosed(true);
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
                      setClosed(true);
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
    category: { fontSize: 13, fontWeight: "600", textAlign: "center" },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    tile: {
      flexGrow: 1,
      flexBasis: "28%",
      minWidth: 78,
      minHeight: 68,
      padding: 6,
      alignItems: "center",
      gap: 6,
      backgroundColor: palette.surface,
    },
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
