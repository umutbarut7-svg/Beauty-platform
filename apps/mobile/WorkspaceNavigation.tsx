import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  dailyDestinations,
  insightLabels,
  professionalDestinations,
  type BusinessView,
  type InsightSection,
  type WorkspaceDestination,
} from "./navigation";
import { AppText as Text, createThemedStyles } from "./ui";

export function WorkspaceNavigation({
  canManageSchedule,
  canReadFinance,
  view,
  onView,
  onOpen,
  busy,
}: {
  canManageSchedule: boolean;
  canReadFinance: boolean;
  view: BusinessView;
  onView: (view: BusinessView) => void;
  onOpen: (route: WorkspaceDestination) => void;
  busy: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.group}>
      <View style={styles.row} accessibilityRole="tablist">
        {(["daily", "professional"] as const).map((choice) => (
          <Pressable
            key={choice}
            disabled={busy}
            accessibilityRole="tab"
            accessibilityState={{ selected: view === choice, disabled: busy }}
            onPress={() => onView(choice)}
            style={[styles.segment, view === choice && styles.selected]}
          >
            <Text>{choice === "daily" ? "Sade" : "Profesyonel"}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        {(view === "daily"
          ? dailyDestinations
          : [...dailyDestinations, ...professionalDestinations]
        )
          .filter(
            (route) =>
              (canReadFinance || route.screen !== "insights") &&
              (canManageSchedule ||
                !["setup", "inventory", "b2b"].includes(route.screen)),
          )
          .map((route) => (
            <Pressable
              key={route.label}
              accessibilityRole="button"
              accessibilityLabel={route.label}
              accessibilityHint={route.detail}
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={() => onOpen(route)}
              style={({ pressed }) => [styles.tile, pressed && styles.selected]}
            >
              <Text style={styles.tileTitle}>{route.label}</Text>
              <Text style={styles.detail}>{route.detail}</Text>
            </Pressable>
          ))}
      </View>
      {view === "daily" && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={() => onView("professional")}
          style={styles.more}
        >
          <Text style={styles.moreText}>Tüm işletme araçlarını gör</Text>
        </Pressable>
      )}
    </View>
  );
}

export function InsightNavigation({
  section,
  onSelect,
  busy,
}: {
  section: InsightSection;
  onSelect: (section: InsightSection) => void;
  busy: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row} accessibilityRole="tablist">
      {(Object.keys(insightLabels) as InsightSection[]).map((group) => (
        <Pressable
          key={group}
          accessibilityRole="tab"
          accessibilityState={{ selected: group === section, disabled: busy }}
          disabled={busy}
          onPress={() => onSelect(group)}
          style={[styles.segment, group === section && styles.selected]}
        >
          <Text>{insightLabels[group]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function NavigationPane({
  visible,
  children,
}: {
  visible: boolean;
  children: ReactNode;
}) {
  const styles = useStyles();
  const [visited, setVisited] = useState(visible);
  if (!visited && !visible) return null;
  if (!visited && visible) setVisited(true);
  return (
    <View
      style={[styles.group, !visible && styles.hidden]}
      accessibilityElementsHidden={!visible}
      importantForAccessibility={visible ? "auto" : "no-hide-descendants"}
    >
      {children}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    group: { gap: 12 },
    hidden: { display: "none" },
    row: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    segment: {
      flexGrow: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      paddingHorizontal: 12,
    },
    tile: {
      flexBasis: "46%",
      flexGrow: 1,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
      borderRadius: 14,
      padding: 12,
      gap: 4,
    },
    selected: {
      backgroundColor: palette.raised,
      borderColor: palette.lavender,
    },
    tileTitle: { fontWeight: "600", fontSize: 14 },
    detail: { color: palette.muted, fontSize: 12, lineHeight: 18 },
    more: { minHeight: 48, justifyContent: "center", alignItems: "flex-start" },
    moreText: { color: palette.lavender, fontWeight: "600" },
  }),
);
