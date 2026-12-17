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
      <Text accessibilityRole="header">Hizmet katkısı</Text>
      <Text>
        Tamamlanan hizmetler · tahsilat, iade, sarf ve prim. Genel giderler
        hariç.
      </Text>
      <View style={{ flexDirection: "row", gap: 4, flexWrap: "wrap" }}>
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
          <Text key={"summary-" + group.currency}>
            {group.currency} · {group.completed} işlem ·{" "}
            {group.contribution === null
              ? group.incomplete + " hizmet grubunda eksik kayıt var."
              : "Toplam doğrudan katkı " +
                (group.minorUnit === null
                  ? group.contribution + " alt birim"
                  : formatMinorUnits(
                      group.contribution,
                      group.currency,
                      group.minorUnit,
                    ))}
          </Text>
        ))}
      {report?.items.map((row) => {
        const money = (value: string | null) =>
          value === null
            ? "Eksik kayıt"
            : row.minorUnit === null
              ? `${value} ${row.currency} alt birim`
              : formatMinorUnits(value, row.currency, row.minorUnit);
        return (
          <View key={row.serviceId + ":" + row.currency} style={{ gap: 3 }}>
            <Text accessibilityRole="header">
              {row.serviceName} · {row.completed} hizmet
            </Text>
            <Text>
              Brüt {money(row.gross)} · İndirim {money(row.discount)}
            </Text>
            {row.usage.map((x) => (
              <Text key={x.productId + ":" + x.unit}>
                {x.productName} · {x.quantity.replace(".", ",")} {x.unit}
              </Text>
            ))}
            <Text>
              Tahsilat {money(row.collected)} · İade {money(row.refunded)}
            </Text>
            <Text>
              Sarf {money(row.materials)} · Komisyon {money(row.commission)}
            </Text>
            <Text>
              Hizmet kârı (sabit giderler hariç) {money(row.contribution)}
            </Text>
            {row.contribution === null && (
              <Text>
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
