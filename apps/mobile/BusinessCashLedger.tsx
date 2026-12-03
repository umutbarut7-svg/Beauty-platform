import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { ApiError, type MvpApiClient } from "@beauty-platform/types";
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
  const [cursor, setCursor] = useState<string | null>(null);
  async function load(after?: string) {
    const base = `/businesses/${encodeURIComponent(businessId)}/financial/ledger`;
    if (!after) {
      setEntries(null);
      setCursor(null);
    }
    let page: { items: Entry[]; nextCursor?: string | null };
    try {
      page = await api.request(
        `${base}/page${after ? `?after=${encodeURIComponent(after)}` : ""}`,
      );
    } catch (error) {
      if (after || !(error instanceof ApiError) || error.status !== 404)
        throw error;
      page = await api.request(base);
    }
    if (page.items.some((entry) => entry.businessId !== businessId))
      throw new Error("Financial ledger scope mismatch");
    if (after && page.nextCursor === after)
      throw new Error("Cash ledger cursor did not advance");
    setEntries((previous) => [
      ...new Map(
        [...(after ? (previous ?? []) : []), ...page.items].map((entry) => [
          entry.id,
          entry,
        ]),
      ).values(),
    ]);
    setCursor(page.nextCursor ?? null);
  }
  return (
    <View style={styles.group}>
      <Text style={styles.heading}>Kasa hareketleri</Text>
      {button("Son kasa hareketlerini göster", () => load(), true)}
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
      {cursor &&
        button("Daha fazla kasa hareketi göster", () => load(cursor), true)}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { color: palette.text, fontWeight: "600" },
  detail: { color: palette.muted },
});
