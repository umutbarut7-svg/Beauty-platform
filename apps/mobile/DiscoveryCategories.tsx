import { StudioIcon } from "./StudioIcon";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  storefront,
  discoveryCategories,
  type MvpApiClient,
} from "@beauty-platform/types";

import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";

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
  const palette = useOrzellPalette();
  const [query, setQuery] = useState("");
  const [categories, setCategories] = useState<DiscoveryCategory[] | null>(
    null,
  );
  const [expanded, setExpanded] = useState(false);
  const [sourceSector, setSourceSector] = useState(initialSector);
  const [manualId, setSelectedId] = useState<string>();
  const initialMatches =
    initialSector === undefined
      ? []
      : categories?.filter(
          (item) => storefront.sectorPosition(item.name) === initialSector,
        );
  const selectedId =
    manualId ??
    (initialMatches?.length === 1 ? initialMatches[0]?.id : undefined);
  const category = categories?.find(({ id }) => id === selectedId);

  const options = category
    ? discoveryCategories.categoryOptions(category, query)
    : [];
  const [failed, setFailed] = useState(false);
  const [requested, setRequested] = useState(false);
  const [closed, setClosed] = useState(false);
  if (sourceSector !== initialSector) {
    setSourceSector(initialSector);
    setSelectedId(undefined);
    setExpanded(false);
    setClosed(false);
    setQuery("");
  }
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
        if (current) setCategories(data);
      } catch {
        if (current) setFailed(true);
      } finally {
        if (current) setRequested(false);
      }
    });
    return () => {
      current = false;
    };
  }, [visible, api, categories, failed]);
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
                onPress={() => {
                  setQuery("");
                  setSelectedId(item.id === selectedId ? "" : item.id);
                  if (filter) onClear();
                }}
              >
                {storefront.sectorPosition(item.name) !== null ? (
                  <View
                    style={{
                      width: "100%",
                      paddingTop: "80%",
                      overflow: "hidden",
                      borderRadius: 10,
                    }}
                  >
                    <Image
                      // eslint-disable-next-line @typescript-eslint/no-require-imports
                      source={require("./assets/sectors.jpg")}
                      accessible={false}
                      style={{
                        position: "absolute",
                        top: 0,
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
              <TextInput
                accessibilityLabel={category.name + " içinde ara"}
                placeholder="Alt kategori veya hizmet ara"
                placeholderTextColor={palette.muted}
                style={styles.search}
                editable={!busy}
                maxLength={120}
                autoCorrect={false}
                clearButtonMode="while-editing"
                value={query}
                onChangeText={setQuery}
              />
              {(["subcategoryId", "serviceTypeId"] as const).map((field) => {
                const matches = options.filter((item) => item.field === field);
                if (!matches.length) return null;
                return (
                  <View key={field} style={styles.group}>
                    <Text accessibilityRole="header">
                      {field === "subcategoryId"
                        ? "Alt kategoriler"
                        : "Hizmet türleri"}
                    </Text>
                    <View style={styles.row}>
                      {matches.map((item) => (
                        <View key={item.id} style={styles.chip}>
                          {action(
                            item.label,
                            () => {
                              setQuery("");
                              setExpanded(false);
                              setClosed(true);
                              void run(() => onChoose(item));
                            },
                            filter?.field === field && filter.id === item.id,
                          )}
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })}
              {!options.length && (
                <Text accessibilityLiveRegion="polite">
                  {query.trim()
                    ? "Eşleşen kategori veya hizmet bulunamadı."
                    : "Bu kategoride listelenen hizmet türü yok."}
                </Text>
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
    chip: { maxWidth: "100%" },
    search: {
      minHeight: 48,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: palette.border,
      color: palette.text,
      backgroundColor: palette.field,
      paddingHorizontal: 14,
      fontSize: 16,
    },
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
