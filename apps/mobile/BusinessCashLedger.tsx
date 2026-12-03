import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, palette } from "./ui";
import { formatMinorUnits } from "./presentation";

type Entry = {
  id: string;
  businessId: string;
  type: string;
  amountMinor: string;
  currency: string;
  createdAt: string;
};

const labels: Record<string, string> = {
  CHARGE: "Tahsilat",
  REFUND: "İade",
  COMMISSION: "Komisyon",
  PLATFORM_FEE: "Platform kesintisi",
  CREDIT: "Kredi",
  PAYOUT: "Ödeme aktarımı",
  ADJUSTMENT: "Düzeltme",
  REVERSAL: "Ters kayıt",
};

export function BusinessCashLedger({
  api,
  businessId,
  button,
}: {
  api: MvpApiClient;
  businessId: string;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
}) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  return (
    <View style={styles.group}>
      <Text style={styles.heading}>Kasa hareketleri</Text>
      {button(
        "Son kasa hareketlerini göster",
        async () => {
          setEntries(null);
          const { items } = await api.request<{ items: Entry[] }>(
            `/businesses/${encodeURIComponent(businessId)}/financial/ledger`,
          );
          if (items.some((entry) => entry.businessId !== businessId))
            throw new Error("Financial ledger scope mismatch");
          setEntries(items);
        },
        true,
      )}
      {entries?.length === 0 && (
        <Text style={styles.detail}>Kayıtlı kasa hareketi yok.</Text>
      )}
      {entries?.map((entry) => (
        <View key={entry.id}>
          <Text style={styles.heading}>
            {labels[entry.type] ?? "Kasa hareketi"} ·{" "}
            {formatMinorUnits(entry.amountMinor, entry.currency)}
          </Text>
          <Text style={styles.detail}>
            {new Date(entry.createdAt).toLocaleString("tr-TR")}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { color: palette.text, fontWeight: "600" },
  detail: { color: palette.muted },
});
