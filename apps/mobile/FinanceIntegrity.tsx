import { useState } from "react";
import { Pressable, View } from "react-native";
import {
  financeIntegrity as audit,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function FinanceIntegrity({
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
  const [days, setDays] = useState<audit.Period>(30);
  const [result, setResult] = useState<audit.Report | null>(null);
  return (
    <View style={{ gap: 8 }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 18, fontWeight: "600" }}
      >
        İade ve personel ödemesi mutabakatı
      </Text>
      <Text>İşletme içi kayıtlar karşılaştırılır.</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {audit.periods.map((period) => (
          <Pressable
            key={period}
            accessibilityRole="button"
            accessibilityState={{ selected: period === days, disabled: busy }}
            style={{
              padding: 8,
              borderRadius: 8,
              backgroundColor:
                period === days ? palette.raised : palette.surface,
            }}
            disabled={busy}
            onPress={() => {
              setDays(period);
              setResult(null);
            }}
          >
            <Text>Son {period} gün</Text>
          </Pressable>
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => {
          setResult(null);
          void run(async () =>
            setResult(await audit.readFinanceIntegrity(api, businessId, days)),
          );
        }}
      >
        <Text style={{ color: palette.lavender }}>Kayıtları karşılaştır</Text>
      </Pressable>
      {result && (
        <>
          <Text accessibilityRole="header">İade makbuzları</Text>
          <Text>
            {audit.statusLabels[result.refunds.status]} ·{" "}
            {result.refunds.receiptCount} makbuz
          </Text>
          {result.refunds.findings.map((row) => (
            <Text key={row.label}>
              {row.label} · {row.count}
            </Text>
          ))}
          <Text accessibilityRole="header">
            Personel hakedişi ve ödeme kayıtları
          </Text>
          {!result.staff.currencies.length && (
            <Text>Henüz yeterli kayıt yok.</Text>
          )}
          {result.staff.currencies.map((row) => (
            <View key={row.currency} style={{ gap: 4 }}>
              <Text>
                {row.currency} · {audit.statusLabels[row.status]} ·{" "}
                {row.earningCount} kayıt
              </Text>
              {row.findings.map((item) => (
                <Text key={item.label}>
                  {item.label} · {item.count}
                </Text>
              ))}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
