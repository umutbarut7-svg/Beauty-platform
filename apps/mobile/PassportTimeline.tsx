import { earlierVisits } from "./care-history";
import { useCallback, useEffect, useReducer, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  historicalBookingTarget,
  passportVisitDate,
  passportUsedProducts,
  type MvpApiClient,
  type OrzellShareTarget,
  type PassportEntry,
  type VisualArea,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, outcomeLabels } from "./ui";
import { StudioIcon } from "./StudioIcon";
import { PassportVisualComparison } from "./PassportVisualComparison";
import { PassportPhotos } from "./PassportPhotos";
import { initialPassportView, passportView } from "./passport-view";

export function PassportTimeline({
  api,
  items,
  rebook,
  more,
  ready,
  program,
  emptyHistory,
  moreRecords,
  initialSection = "history",
  initialArea = "HAIR",
  onConsultation,
  navigationBusy = false,
}: {
  onConsultation?: (area: VisualArea) => void;
  navigationBusy?: boolean;
  initialSection?: "history" | "photos";
  initialArea?: VisualArea;
  api: MvpApiClient;
  items: readonly PassportEntry[];
  rebook?: (target: OrzellShareTarget | null) => ReactNode;
  more?: boolean;
  ready: boolean;
  program: ReactNode;
  emptyHistory?: ReactNode;
  moreRecords?: ReactNode;
}) {
  const [{ section, expandedId, photoId }, dispatch] = useReducer(
    passportView,
    { ...initialPassportView, section: initialSection },
  );
  const closePhotos = useCallback(
    () => dispatch({ type: "closePhoto", id: photoId }),
    [photoId],
  );
  const styles = useStyles();
  useEffect(() => {
    if (!ready) dispatch({ type: "clearRecords" });
  }, [ready]);
  const earlier = earlierVisits(items);
  const products = passportUsedProducts(items);
  return (
    <View style={styles.stack}>
      <View
        accessibilityRole="tablist"
        accessibilityLabel="Güzellik pasaportu"
        style={styles.tabs}
      >
        {(
          [
            ["history", "Bakım geçmişi", "bookings"],
            ["photos", "Değişim", "passport"],
            ["products", "Ürünler", "inventory"],
            ["program", "Programım", "bookings"],
          ] as const
        ).map(([key, label, icon]) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: section === key }}
            onPress={() => dispatch({ type: "section", section: key })}
            style={[styles.tab, section === key && styles.activeTab]}
          >
            <StudioIcon name={icon} size={19} />
            <Text
              style={[
                styles.tabLabel,
                section === key && styles.activeTabLabel,
              ]}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {/* Keep the calendar mounted for the same account so a section switch
          does not discard its draft or cause an extra private-care read. */}
      <View
        style={section === "program" ? undefined : styles.hidden}
        accessibilityElementsHidden={section !== "program"}
        importantForAccessibility={
          section === "program" ? "auto" : "no-hide-descendants"
        }
      >
        {program}
      </View>
      {section !== "program" && (
        <Text accessibilityRole="header" style={styles.heading}>
          {section === "history"
            ? "Bakım geçmişim"
            : section === "photos"
              ? "Değişim yolculuğum"
              : "Kullanılan ürünler"}
        </Text>
      )}
      {section === "history" && ready && !items.length && emptyHistory}
      {section === "photos" && (
        <PassportVisualComparison
          api={api}
          initialArea={initialArea}
          navigationBusy={navigationBusy}
          onConsultation={
            onConsultation
              ? (area) => {
                  dispatch({ type: "clearRecords" });
                  onConsultation(area);
                }
              : undefined
          }
        />
      )}
      {section === "photos" && ready && !items.length && (
        <Text style={styles.meta}>Henüz kayıtlı bakım sonucu yok.</Text>
      )}
      {section === "products" && ready && (
        <View style={styles.overview}>
          <Text style={styles.meta}>
            {products.length
              ? `${products.length} farklı ürün adı${more ? " · yüklenen kayıtlar" : ""}`
              : "Yüklenen bakım kayıtlarında ürün bilgisi yok."}
          </Text>
          {products.map((name) => (
            <View key={name} style={styles.productRow}>
              <StudioIcon name="inventory" size={18} />
              <Text style={[styles.summary, { flex: 1 }]}>{name}</Text>
            </View>
          ))}
        </View>
      )}
      {section === "photos" && ready && items.length > 0 && (
        <Text style={styles.meta}>
          Özel önce/sonra fotoğraflarını yalnızca seçtiğin bakım kaydında aç.
        </Text>
      )}
      {ready &&
        (section === "history" || section === "photos") &&
        items.map((item) => {
          const previous = earlier.get(item.id);
          const prior = previous && passportVisitDate(previous);
          const visit = passportVisitDate(item);
          const satisfaction = item.satisfaction?.outcome;
          const expanded = section === "history" && expandedId === item.id;
          const photoOpen =
            photoId === item.id && (section === "photos" || expanded);
          return (
            <View key={item.id} style={styles.entry}>
              <View
                style={styles.date}
                accessible
                accessibilityLabel={[visit.day, visit.month, visit.year].join(
                  " ",
                )}
              >
                <Text style={styles.day}>{visit.day}</Text>
                <Text style={styles.meta}>{visit.month}</Text>
                <Text style={styles.meta}>{visit.year}</Text>
              </View>
              <View style={styles.card}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{
                    expanded: section === "photos" ? photoOpen : expanded,
                  }}
                  accessibilityLabel={
                    section === "photos"
                      ? photoActionLabel(item)
                      : (item.appointment?.service.name ?? "Bakım sonucu") +
                        " ayrıntıları"
                  }
                  onPress={() => dispatch({ type: "record", id: item.id })}
                  style={styles.recordHeader}
                >
                  <View style={styles.overviewInfo}>
                    <Text style={styles.heading}>
                      {item.appointment?.service.name ?? "Bakım sonucu"}
                    </Text>
                    {!!item.appointment && (
                      <Text style={styles.meta}>
                        {item.appointment.business.name}
                      </Text>
                    )}
                    {section === "history" && !expanded && (
                      <Text numberOfLines={2} style={styles.meta}>
                        {item.summary}
                      </Text>
                    )}
                  </View>
                  <Text style={styles.photoLabel}>
                    {(section === "photos" ? photoOpen : expanded) ? "−" : "›"}
                  </Text>
                </Pressable>
                {section === "photos" && (
                  <Text style={styles.meta}>
                    {photoOpen
                      ? "Seçilen bakım kaydı"
                      : "Önce / sonra fotoğraflarını aç"}
                  </Text>
                )}
                {expanded && previous && prior && (
                  <View style={styles.products}>
                    <Text style={styles.photoLabel}>
                      Aynı hizmet · {prior.day} {prior.month} {prior.year}
                    </Text>
                    <Text style={styles.summary}>{previous.summary}</Text>
                    {!!previous.satisfaction && (
                      <Text style={styles.meta}>
                        Memnuniyet ·{" "}
                        {outcomeLabels[previous.satisfaction.outcome] ??
                          "Bildirildi"}
                      </Text>
                    )}
                    <Text style={styles.meta}>Yüklenen önceki kayıt</Text>
                  </View>
                )}
                {expanded && (
                  <View>
                    {previous && (
                      <Text style={styles.photoLabel}>
                        Bu bakım · {visit.day} {visit.month}
                      </Text>
                    )}
                    <Text style={styles.summary}>{item.summary}</Text>
                  </View>
                )}
                {expanded && item.appointment?.products?.length ? (
                  <View style={styles.products}>
                    <Text style={styles.meta}>Kullanılan ürünler</Text>
                    <Text style={styles.summary}>
                      {item.appointment.products.join(" · ")}
                    </Text>
                  </View>
                ) : null}
                {expanded && satisfaction && (
                  <Text style={styles.meta}>
                    Memnuniyet · {outcomeLabels[satisfaction] ?? "Bildirildi"}
                  </Text>
                )}
                {photoOpen ? (
                  <PassportPhotos
                    key={item.id}
                    api={api}
                    resultId={item.id}
                    onClose={closePhotos}
                  />
                ) : expanded ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: false }}
                    accessibilityLabel={photoActionLabel(item)}
                    onPress={() => dispatch({ type: "openPhoto", id: item.id })}
                    style={styles.photos}
                  >
                    <StudioIcon name="passport" size={18} />
                    <Text style={styles.photoLabel}>
                      Önce / sonra fotoğrafları
                    </Text>
                    <Text style={styles.photoLabel}>›</Text>
                  </Pressable>
                ) : null}
                {expanded &&
                  rebook?.(
                    historicalBookingTarget(item.businessId, item.appointment),
                  )}
              </View>
            </View>
          );
        })}
      {section !== "program" && ready && moreRecords}
    </View>
  );
}
function photoActionLabel(item: PassportEntry) {
  return (
    (item.appointment?.service.name ?? "Bakım sonucu") +
    " önce / sonra fotoğrafları"
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    stack: { gap: 14 },
    overview: {
      borderRadius: 16,
      padding: 12,
      gap: 8,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
    },
    tabs: { flexDirection: "row", gap: 5 },
    hidden: { display: "none" },
    tabLabel: {
      color: palette.muted,
      fontSize: 11,
      lineHeight: 15,
      textAlign: "center",
      fontWeight: "500",
    },
    activeTabLabel: { color: palette.lavender, fontWeight: "700" },
    tab: {
      flex: 1,
      minHeight: 60,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      padding: 5,
    },
    activeTab: {
      backgroundColor: palette.raised,
      borderColor: palette.lavender,
    },
    recordHeader: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
    },
    productRow: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      borderTopWidth: 1,
      borderColor: palette.border,
      paddingTop: 6,
    },
    overviewInfo: { flex: 1, minWidth: 0 },
    entry: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
    date: {
      width: 57,
      flexShrink: 0,
      alignItems: "center",
      paddingVertical: 8,
      borderRadius: 14,
      borderWidth: 1,
      backgroundColor: palette.raised,
      borderColor: palette.border,
    },
    day: {
      color: palette.lavender,
      fontSize: 21,
      fontWeight: "700",
      fontVariant: ["tabular-nums"],
    },
    meta: { color: palette.muted, fontSize: 12, lineHeight: 17 },
    summary: { color: palette.text, lineHeight: 22 },
    card: {
      minWidth: 0,
      flex: 1,
      gap: 8,
      padding: 12,
      borderRadius: 18,
      borderWidth: 1,
      backgroundColor: palette.surface,
      borderColor: palette.border,
    },
    heading: { color: palette.text, fontSize: 16, fontWeight: "700" },
    products: { padding: 8, borderRadius: 12, backgroundColor: palette.raised },
    photos: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 10,
      borderRadius: 12,
      backgroundColor: palette.raised,
      borderWidth: 1,
      borderColor: palette.border,
    },
    photoLabel: { color: palette.lavender, fontWeight: "600", flexShrink: 1 },
  }),
);
