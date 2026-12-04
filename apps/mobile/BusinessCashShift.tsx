import { useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";
import { formatMinorUnits } from "./presentation";

type Receipt = {
  id: string;
  businessId: string;
  currency: string;
  openingMinor: string;
  countedClosingMinor: string | null;
  expectedClosingMinor?: string | null;
  closingVarianceMinor?: string | null;
};
type Snapshot = {
  businessId: string;
  currency: string;
  current: Receipt | null;
  lastClosed: Receipt | null;
};

export function parseCashCount(value: string, currency: string) {
  const digits =
    new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const parts = /^(0|[1-9]\d{0,17})(?:[.,](\d+))?$/.exec(value.trim());
  const fraction = parts?.[2] ?? "";
  if (!parts || fraction.length > digits)
    throw new Error("Geçerli bir kasa tutarı girin.");
  const amount = BigInt(parts[1]! + fraction.padEnd(digits, "0")).toString();
  if (amount.length > 18) throw new Error("Geçerli bir kasa tutarı girin.");
  return amount;
}

export function BusinessCashShift({
  api,
  businessId,
  button,
  input,
}: {
  api: MvpApiClient;
  businessId: string;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
  input: (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const base = `/businesses/${encodeURIComponent(businessId)}/financial/cash-shift`;
  const reload = async () => {
    setSnapshot(null);
    const next = await api.request<Snapshot>(base);
    if (
      next.businessId !== businessId ||
      [next.current, next.lastClosed].some(
        (row) => row && row.businessId !== businessId,
      )
    )
      throw new Error("Cash shift scope mismatch");
    setSnapshot(next);
  };
  const current = snapshot?.current;
  const currency = current?.currency ?? snapshot?.currency;
  const last = snapshot?.lastClosed;
  const variance = last?.closingVarianceMinor;
  return (
    <View style={styles.group}>
      <Text style={styles.heading}>Kasa açılış ve kapanış</Text>
      {button(
        "Kasa durumunu göster",
        async () => {
          setDraft("");
          setMessage("");
          await reload();
        },
        true,
      )}
      {snapshot && currency && (
        <>
          <Text>
            {current
              ? `Kasa açık · Açılış ${formatMinorUnits(current.openingMinor, currency)}`
              : "Kasa kapalı"}
          </Text>
          {current?.expectedClosingMinor != null && (
            <Text>
              Beklenen nakit ·{" "}
              {formatMinorUnits(current.expectedClosingMinor, current.currency)}
            </Text>
          )}
          {last?.expectedClosingMinor != null &&
            variance != null &&
            /^-?\d+$/.test(variance) && (
              <>
                <Text>
                  Son kapanış beklenen nakit ·{" "}
                  {formatMinorUnits(last.expectedClosingMinor, last.currency)}
                </Text>
                <Text>
                  {variance === "0"
                    ? "Kasa sayımı mutabık"
                    : `${variance.startsWith("-") ? "Kasa açığı" : "Kasa fazlası"} · ${formatMinorUnits(variance.replace(/^-/, ""), last.currency)}`}
                </Text>
              </>
            )}
          {snapshot.lastClosed && (
            <Text>
              Son kapanış sayımı ·{" "}
              {formatMinorUnits(
                snapshot.lastClosed.countedClosingMinor ?? undefined,
                snapshot.lastClosed.currency,
              )}
            </Text>
          )}
          {input(
            current
              ? `Sayılan nakit (${currency})`
              : `Açılış nakdi (${currency})`,
            draft,
            setDraft,
          )}
          {button(
            current ? "Kasa sayımını kaydet ve kapat" : "Kasayı aç",
            async () => {
              setMessage("");
              let amount: string;
              try {
                amount = parseCashCount(draft, currency);
              } catch {
                setMessage("Geçerli bir kasa tutarı girin.");
                return;
              }
              await api.request(
                current
                  ? `${base}/${encodeURIComponent(current.id)}/close`
                  : base,
                "POST",
                current
                  ? { countedMinor: amount }
                  : { amountMinor: amount, currency },
              );
              setDraft("");
              await reload();
            },
            true,
          )}
          {!!message && <Text accessibilityRole="alert">{message}</Text>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { fontWeight: "600" },
});
