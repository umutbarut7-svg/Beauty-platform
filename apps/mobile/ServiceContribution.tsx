import { ActionButton } from "./ActionButton";
import { useState } from "react";
import { Pressable, View } from "react-native";
import {
  businessInventory,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function ServiceContribution({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [report, setReport] = useState<Awaited<
    ReturnType<typeof businessInventory.readServiceContribution>
  > | null>(null);
  const palette = useOrzellPalette();
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 18, fontWeight: "700", marginBottom: 4 }}
      >
        Hizmet katkısı
      </Text>
      <Text style={{ fontSize: 12, color: palette.muted, marginBottom: 10 }}>
        Tamamlanan hizmetler · Genel giderler hariç
      </Text>
      <View
        style={{
          flexDirection: "row",
          gap: 4,
          flexWrap: "wrap",
          marginBottom: 12,
        }}
      >
        {businessInventory.contributionPeriods.map(({ days, label }) => (
          <Pressable
            key={days}
            accessibilityRole="button"
            accessibilityLabel={label + " hizmet katkısı"}
            accessibilityState={{
              selected: report?.days === days,
              disabled: busy,
            }}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                setReport(null);
                setReport(
                  await businessInventory.readServiceContribution(
                    api,
                    businessId,
                    undefined,
                    days,
                  ),
                );
              })
            }
            style={{
              flexGrow: 1,
              justifyContent: "center",
              minHeight: 44,
              paddingHorizontal: 8,
              borderRadius: 12,
              borderWidth: 1,
              borderColor:
                report?.days === days ? palette.lavender : palette.border,
              backgroundColor:
                report?.days === days ? palette.raised : palette.surface,
              opacity: busy ? 0.55 : 1,
            }}
          >
            <Text
              style={{
                textAlign: "center",
                fontWeight: report?.days === days ? "700" : "500",
              }}
            >
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {report && !report.items.length && (
        <Text>Bu dönemde tamamlanmış hizmet bulunamadı.</Text>
      )}
      {report?.hasMore && (
        <Text>
          {report.items.length} hizmet ve para birimi grubu yüklendi. Toplam
          için kalan kayıtları yükleyin.
        </Text>
      )}
      {report &&
        businessInventory.contributionTotals(report).map((group) => (
          <View
            key={"summary-" + group.currency}
            style={{
              backgroundColor: palette.raised,
              borderRadius: 14,
              borderWidth: 1,
              borderColor: palette.border,
              padding: 14,
              marginBottom: 12,
            }}
          >
            <Text
              style={{ fontSize: 12, color: palette.muted, fontWeight: "600" }}
            >
              Toplam doğrudan katkı · {group.currency}
            </Text>
            <Text
              style={{
                fontSize: group.contribution === null ? 16 : 26,
                fontWeight: "700",
                marginVertical: 5,
                color: palette.text,
              }}
            >
              {group.contribution === null
                ? "Hesaplanamadı"
                : group.minorUnit === null
                  ? group.contribution + " alt birim"
                  : formatMinorUnits(
                      group.contribution,
                      group.currency,
                      group.minorUnit,
                    )}
            </Text>
            <Text style={{ fontSize: 12, color: palette.muted }}>
              {group.completed} işlem
              {group.contribution === null
                ? " · " + group.incomplete + " hizmet grubunda eksik kayıt"
                : ""}
            </Text>
          </View>
        ))}
      {report?.items.map((row) => {
        const money = (value: string | null) =>
          value === null
            ? "Eksik kayıt"
            : row.minorUnit === null
              ? `${value} ${row.currency} alt birim`
              : formatMinorUnits(value, row.currency, row.minorUnit);
        const metricPairs = [
          [
            ["Brüt", row.gross],
            ["İndirim", row.discount],
          ],
          [
            ["Tahsilat", row.collected],
            ["İade", row.refunded],
          ],
          [
            ["Sarf", row.materials],
            ["Komisyon", row.commission],
          ],
        ] as const;
        return (
          <View
            key={row.serviceId + ":" + row.currency}
            style={{
              borderTopWidth: 1,
              borderTopColor: palette.border,
              paddingTop: 12,
              marginBottom: 14,
            }}
          >
            <Text
              accessibilityRole="header"
              style={{ fontWeight: "700", fontSize: 16 }}
            >
              {row.serviceName}
            </Text>
            <Text
              style={{ fontSize: 12, color: palette.muted, marginBottom: 10 }}
            >
              {row.completed} hizmet · {row.currency}
            </Text>
            {metricPairs.map((pair) => (
              <View
                key={pair[0][0]}
                style={{ flexDirection: "row", marginBottom: 8 }}
              >
                {pair.map(([label, amount]) => (
                  <View
                    key={label}
                    style={{ flex: 1, minWidth: 0, paddingRight: 8 }}
                  >
                    <Text style={{ fontSize: 12, color: palette.muted }}>
                      {label}
                    </Text>
                    <Text style={{ fontWeight: "600", fontSize: 15 }}>
                      {money(amount)}
                    </Text>
                  </View>
                ))}
              </View>
            ))}
            {row.usage.map((x) => (
              <Text
                key={x.productId + ":" + x.unit}
                style={{ fontSize: 12, color: palette.muted, marginTop: 3 }}
              >
                {x.productName} · {x.quantity.replace(".", ",")} {x.unit}
              </Text>
            ))}
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: palette.border,
                paddingTop: 10,
                marginTop: 10,
              }}
            >
              <Text style={{ color: palette.muted, fontSize: 12 }}>
                Hizmet katkısı (genel giderler hariç)
              </Text>
              <Text
                style={{
                  fontWeight: "700",
                  fontSize: 19,
                  color: palette.text,
                  marginTop: 3,
                }}
              >
                {money(row.contribution)}
              </Text>
            </View>
            {row.contribution === null && (
              <Text
                style={{ fontSize: 12, color: palette.muted, marginTop: 4 }}
              >
                İncelenecek kayıtlar · Tahsilat {row.missingCollection} · Sarf{" "}
                {row.missingMaterials} · Komisyon {row.missingCommission}
              </Text>
            )}
          </View>
        );
      })}
      {report?.hasMore && (
        <ActionButton
          title="Daha fazla hizmet göster"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              setReport(
                await businessInventory.moreServiceContribution(
                  api,
                  businessId,
                  report,
                ),
              );
            })
          }
        />
      )}
    </View>
  );
}
