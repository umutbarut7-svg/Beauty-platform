import { useState } from "react";
import { Pressable, View } from "react-native";
import { aiCostOverview, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function AICostOverview({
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
  const palette = useOrzellPalette();
  const [report, setReport] = useState<aiCostOverview.Overview | null>(null);
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 18, fontWeight: "600" }}
      >
        AI kullanım maliyeti
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => {
          setReport(null);
          void run(async () =>
            setReport(await aiCostOverview.readAICostOverview(api, businessId)),
          );
        }}
      >
        <Text style={{ color: palette.lavender }}>Maliyetleri görüntüle</Text>
      </Pressable>
      {report && (
        <>
          <Text>
            {report.from} – {report.through} · {report.timezone}
          </Text>
          <Text accessibilityRole="header">Kayıtlı maliyet</Text>
          {report.costs.length ? (
            report.costs.map((row) => (
              <Text key={row.currency}>
                {aiCostOverview.formatCost(row.costMicroMinor, row.currency)} ·{" "}
                {row.receiptCount} kayıt
              </Text>
            ))
          ) : (
            <Text>Bu dönemde kayıtlı maliyet yok.</Text>
          )}
          <Text accessibilityRole="header">Açık işlemlerin tahmini tutarı</Text>
          {report.pending.length ? (
            report.pending.map((row) => (
              <Text key={row.currency + row.state}>
                {aiCostOverview.states[row.state]} ·{" "}
                {aiCostOverview.formatCost(
                  row.estimatedMicroMinor,
                  row.currency,
                )}{" "}
                · {row.callCount} işlem
              </Text>
            ))
          ) : (
            <Text>Açık işlem yok.</Text>
          )}
        </>
      )}
    </View>
  );
}
