import { useState } from "react";
import { dockLayout } from "./dock-layout";
import {
  ScrollView,
  useWindowDimensions,
  Pressable,
  View,
  StyleSheet,
} from "react-native";
import { StudioIcon } from "./StudioIcon";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";
import type { Mode, Screen, InsightSection } from "./navigation";
type Route = Screen | "home" | "quick";
type Item = [Route, string, InsightSection?];
type Access = { manage: boolean; finance: boolean; selected: boolean };
export function shortcuts({ manage, finance, selected }: Access): Item[] {
  if (!selected) return [["workspace", "İşletme seç"]];
  const items: Item[] = [
    ["bookings", "Takvim"],
    ["customers", "Müşteriler"],
  ];
  if (finance)
    items.push(
      ["insights", "Kasa", "cash"],
      ["insights", "Hakedişler", "earnings"],
    );
  if (manage)
    items.push(
      ["inventory", "Stok"],
      ["setup", "Hizmetler"],
      ["b2b", "Tedarik"],
    );
  if (finance) items.push(["insights", "Asistan", "growth"]);
  return items;
}
export function StudioTiles({
  items,
  busy,
  open,
}: {
  items: Item[];
  busy: boolean;
  open: (route: Route, section?: InsightSection) => void;
}) {
  const s = styles();
  const { width, height, fontScale } = useWindowDimensions();
  const { tileWidth } = dockLayout(width, height, fontScale);
  return (
    <View style={s.tiles}>
      {items.map(([route, label, section]) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          key={label}
          onPress={() => open(route, section)}
          style={({ pressed }) => [
            s.tile,
            { flexBasis: tileWidth },
            pressed && s.active,
          ]}
        >
          <StudioIcon
            size={20}
            name={
              section === "growth"
                ? "spark"
                : section === "earnings"
                  ? "chart"
                  : route
            }
          />
          <Text style={s.caption}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}
export function StudioDock({
  mode,
  screen,
  home,
  access,
  busy,
  open,
}: {
  mode: Mode;
  screen: Screen;
  home: boolean;
  access: Access;
  busy: boolean;
  open: (target: Screen | "home", section?: InsightSection) => void;
}) {
  const s = styles(),
    p = useOrzellPalette();
  const [expanded, toggle] = useState(false);
  const { width, height, fontScale } = useWindowDimensions();
  const { compact, menuHeight } = dockLayout(width, height, fontScale);
  const personal = mode === "customer";
  const tabs: Item[] = personal
    ? [
        ["home", "Ana Sayfa"],
        ["bookings", "Randevular"],
        ["quick", "Hızlı işlemler"],
        ["discover", "Keşfet"],
        ["account", "Profil"],
      ]
    : [
        ["workspace", "Panel"],
        ["bookings", "Takvim"],
        ["quick", "Hızlı işlemler"],
        access.manage ? ["b2b", "B2B"] : ["customers", "Müşteriler"],
        ["account", "Menü"],
      ];
  const actions: Item[] = personal
    ? [
        ["discover", "Randevu al"],
        ["passport", "Bakımım"],
        ["consultation", "Görsel AI"],
      ]
    : shortcuts(access);
  function go(route: Route, section?: InsightSection) {
    if (busy) return;
    if (route === "quick") {
      toggle(!expanded);
      return;
    }
    toggle(false);
    open(route, section);
  }
  return (
    <View style={s.dock}>
      {expanded && (
        <ScrollView
          accessibilityLabel="Hızlı işlem menüsü"
          style={[s.quickMenu, { maxHeight: menuHeight, flexGrow: 0 }]}
          keyboardShouldPersistTaps="handled"
          onAccessibilityEscape={() => toggle(false)}
        >
          <Text accessibilityRole="header" style={s.quickTitle}>
            Hızlı işlemler
          </Text>
          <StudioTiles items={actions} busy={busy} open={go} />
        </ScrollView>
      )}
      <View style={s.bar}>
        {tabs.map(([route, label]) => {
          const quick = route === "quick",
            active = quick ? expanded : route === (home ? "home" : screen);
          const disabled =
            busy ||
            (!personal &&
              !access.selected &&
              (route === "customers" || route === "bookings"));
          return (
            <Pressable
              key={route}
              accessibilityLabel={label}
              accessibilityHint={
                quick
                  ? expanded
                    ? "Menüyü kapatır"
                    : "Menüyü açar"
                  : undefined
              }
              accessibilityRole={quick ? "button" : "tab"}
              accessibilityState={
                quick ? { expanded, disabled } : { selected: active, disabled }
              }
              disabled={disabled}
              onPress={() => go(route)}
              style={[s.tab, active && !quick && s.tabActive]}
            >
              {quick ? (
                <View style={s.orb}>
                  <StudioIcon name={expanded ? "close" : "plus"} color="#fff" />
                </View>
              ) : (
                <>
                  <StudioIcon
                    name={!personal && route === "account" ? "menu" : route}
                    color={active ? p.lavender : p.muted}
                    size={compact ? 23 : 20}
                  />
                  {!compact && (
                    <Text style={[s.label, active && s.current]}>{label}</Text>
                  )}
                  {active && <View style={s.indicator} />}
                </>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
const styles = createThemedStyles((p) =>
  StyleSheet.create({
    dock: {
      backgroundColor: p.background,
      borderTopWidth: 1,
      borderColor: p.border,
      paddingHorizontal: 6,
      paddingVertical: 4,
    },
    quickMenu: {
      paddingHorizontal: 5,
      paddingTop: 7,
      borderRadius: 16,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.border,
      marginBottom: 4,
    },
    quickTitle: {
      color: p.text,
      fontSize: 12,
      fontWeight: "600",
      paddingHorizontal: 6,
    },
    bar: { flexDirection: "row", alignItems: "center" },
    tab: {
      flex: 1,
      minHeight: 54,
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      borderRadius: 12,
    },
    tabActive: { backgroundColor: p.raised },
    orb: {
      width: 44,
      height: 44,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: p.primary,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: p.lavender,
      shadowColor: "#903aff",
      shadowOpacity: 0.5,
      shadowRadius: 9,
      shadowOffset: { width: 0, height: 1 },
      elevation: 4,
    },
    tiles: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 6,
      paddingVertical: 6,
    },
    tile: {
      flexGrow: 1,
      paddingHorizontal: 4,
      minWidth: 65,
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      minHeight: 54,
      paddingVertical: 5,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: p.border,
      backgroundColor: p.surface,
    },
    active: { backgroundColor: p.raised },
    caption: {
      maxWidth: "100%",
      fontSize: 12,
      fontWeight: "500",
      textAlign: "center",
    },
    label: {
      maxWidth: "100%",
      fontSize: 11,
      textAlign: "center",
      color: p.muted,
    },
    indicator: {
      height: 2,
      width: 15,
      borderRadius: 1,
      backgroundColor: p.lavender,
    },
    current: { color: p.lavender, fontWeight: "700" },
  }),
);
