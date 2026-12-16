import { useCallback, useState, type ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  historicalBookingTarget,
  passportVisitDate,
  passportUsedProducts,
  type MvpApiClient,
  type OrzellShareTarget,
  type PassportEntry,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, outcomeLabels } from "./ui";
import { StudioIcon } from "./StudioIcon";
import { PassportPhotos } from "./PassportPhotos";

export function PassportTimeline({
  api,
  items,
  rebook,
  more,
}: {
  api: MvpApiClient;
  items: readonly PassportEntry[];
  rebook?: (target: OrzellShareTarget | null) => ReactNode;
  more?: boolean;
}) {
  const [photoId, setPhotoId] = useState<string>();
  const [productsOpen, setProductsOpen] = useState(false);
  const closePhotos = useCallback(() => setPhotoId(undefined), []);
  const styles = useStyles();
  if (!items.length) return null;
  const products = passportUsedProducts(items);
  return (
    <View style={styles.stack}>
      {products.length > 0 && (
        <View style={styles.overview}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: productsOpen }}
            onPress={() => setProductsOpen(!productsOpen)}
            style={styles.overviewAction}
          >
            <StudioIcon name="inventory" size={24} />
            <View style={styles.overviewInfo}>
              <Text style={styles.heading}>Kullanılan ürünler</Text>
              <Text style={styles.meta}>
                {products.length} farklı ürün adı
                {more ? " · yüklenen kayıtlar" : ""}
              </Text>
            </View>
            <Text style={styles.photoLabel}>{productsOpen ? "−" : "+"}</Text>
          </Pressable>
          {productsOpen &&
            products.map((name) => (
              <Text key={name} style={styles.summary}>
                {name}
              </Text>
            ))}
        </View>
      )}
      <Text accessibilityRole="header" style={styles.heading}>
        Bakım geçmişim
      </Text>
      {items.map((item) => {
        const visit = passportVisitDate(item);
        const satisfaction = item.satisfaction?.outcome;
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
              <Text accessibilityRole="header" style={styles.heading}>
                {item.appointment?.service.name ?? "Bakım sonucu"}
              </Text>
              {item.appointment && (
                <Text style={styles.meta}>
                  {item.appointment.business.name}
                </Text>
              )}
              <Text style={styles.summary}>{item.summary}</Text>
              {item.appointment?.products?.length ? (
                <View style={styles.products}>
                  <Text style={styles.meta}>Kullanılan ürünler</Text>
                  <Text style={styles.summary}>
                    {item.appointment.products.join(" · ")}
                  </Text>
                </View>
              ) : null}
              {satisfaction && (
                <Text style={styles.meta}>
                  Memnuniyet · {outcomeLabels[satisfaction] ?? "Bildirildi"}
                </Text>
              )}
              {photoId === item.id ? (
                <PassportPhotos
                  key={item.id}
                  api={api}
                  resultId={item.id}
                  onClose={closePhotos}
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: false }}
                  accessibilityLabel={photoActionLabel(item)}
                  onPress={() => setPhotoId(item.id)}
                  style={styles.photos}
                >
                  <StudioIcon name="passport" size={18} />
                  <Text style={styles.photoLabel}>
                    Önce / sonra fotoğrafları
                  </Text>
                  <Text style={styles.photoLabel}>›</Text>
                </Pressable>
              )}
              {rebook?.(
                historicalBookingTarget(item.businessId, item.appointment),
              )}
            </View>
          </View>
        );
      })}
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
    overviewAction: {
      minHeight: 48,
      alignItems: "center",
      gap: 10,
      flexDirection: "row",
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
