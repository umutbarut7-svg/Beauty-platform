import { useRef, useState, type ReactNode } from "react";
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
  closingVarianceReason?: string | null;
  openedById?: string;
  closedById?: string | null;
  openedByName?: string | null;
  closedByName?: string | null;
};
type Snapshot = {
  businessId: string;
  currency: string;
  current: Receipt | null;
  lastClosed: Receipt | null;
  movements?: Movement[];
};

type Movement = {
  id: string;
  businessId: string;
  shiftId: string;
  currency: string;
  direction: "IN" | "OUT";
  amountMinor: string;
  reason: string;
  actorId: string;
};
type CloseReport = {
  businessId: string;
  day?: string;
  month?: string;
  timezone: string;
  shifts: Receipt[];
  totals: Array<{
    currency: string;
    collectedMinor: string;
    refundedMinor: string;
    commissionMinor: string;
    platformFeeMinor: string;
    discountMinor: string;
    netMinor: string;
    cashInMinor?: string;
    cashOutMinor?: string;
    tenders: Array<{
      method: "CASH" | "POS" | "BANK_TRANSFER" | null;
      collectedMinor: string;
      refundedMinor: string;
    }>;
    staff: Array<{
      actorId: string | null;
      name: string | null;
      ticketCount: number;
      collectedMinor: string;
      refundedMinor: string;
      cashInMinor: string;
      cashOutMinor: string;
    }>;
  }>;
};
const tenderLabels = {
  CASH: "Nakit",
  POS: "POS",
  BANK_TRANSFER: "Havale",
} as const;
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
  const [varianceReason, setVarianceReason] = useState("");
  const [direction, setDirection] = useState<Movement["direction"] | null>(
    null,
  );
  const [movementAmount, setMovementAmount] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const movementKeys = useRef(new Map<string, string>());
  const [day, setDay] = useState("");
  const [month, setMonth] = useState("");
  const [report, setReport] = useState<CloseReport | null>(null);
  const base = `/businesses/${encodeURIComponent(businessId)}/financial/cash-shift`;
  const reload = async () => {
    setSnapshot(null);
    const next = await api.request<Snapshot>(base);
    if (
      next.businessId !== businessId ||
      [next.current, next.lastClosed].some(
        (row) => row && row.businessId !== businessId,
      ) ||
      next.movements?.some(
        (row) =>
          row.businessId !== businessId ||
          row.shiftId !== (next.current ?? next.lastClosed)?.id,
      )
    )
      throw new Error("Cash shift scope mismatch");
    setSnapshot(next);
  };
  const current = snapshot?.current;
  const currency = current?.currency ?? snapshot?.currency;
  const last = snapshot?.lastClosed;
  const variance = last?.closingVarianceMinor;
  async function addMovement() {
    if (!current || !direction) return;
    let amountMinor: string;
    const reason = movementReason.trim();
    try {
      amountMinor = parseCashCount(movementAmount, current.currency);
      if (amountMinor === "0" || !reason) throw new Error();
    } catch {
      setMessage("Pozitif bir tutar ve işlem gerekçesi girin.");
      return;
    }
    const fingerprint = JSON.stringify([
      current.id,
      direction,
      amountMinor,
      reason,
    ]);
    const requestId =
      movementKeys.current.get(fingerprint) ??
      `drawer-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    movementKeys.current.set(fingerprint, requestId);
    const posted = await api.request<Movement>(
      `${base}/${encodeURIComponent(current.id)}/movements`,
      "POST",
      { direction, amountMinor, reason, requestId },
    );
    if (
      posted.businessId !== businessId ||
      posted.shiftId !== current.id ||
      posted.currency !== current.currency ||
      posted.direction !== direction ||
      posted.amountMinor !== amountMinor ||
      posted.reason !== reason
    )
      throw new Error("Cash movement scope mismatch");
    movementKeys.current.delete(fingerprint);
    setDirection(null);
    setMovementAmount("");
    setMovementReason("");
    setMessage("");
    setReport(null);
    await reload();
  }

  async function readReport(period: "day" | "month") {
    const monthly = period === "month";
    const date = (monthly ? month : day).trim();
    setReport(null);
    const route = monthly ? "monthly-close" : "daily-close";
    const next = await api.request<CloseReport>(
      `/businesses/${encodeURIComponent(businessId)}/financial/${route}${date ? `?${period}=${encodeURIComponent(date)}` : ""}`,
    );
    if (
      next.businessId !== businessId ||
      !next[period] ||
      (date && next[period] !== date) ||
      next.shifts.some((shift) => shift.businessId !== businessId)
    )
      throw new Error("Financial report scope mismatch");
    setReport(next);
  }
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
          {!!last?.closingVarianceReason && (
            <Text>Kasa farkı gerekçesi · {last.closingVarianceReason}</Text>
          )}
          {snapshot.movements?.map((row) => (
            <Text key={row.id}>
              {row.direction === "IN" ? "Nakit giriş" : "Nakit çıkış"} ·{" "}
              {formatMinorUnits(row.amountMinor, row.currency)} · {row.reason} ·{" "}
              {row.actorId}
            </Text>
          ))}
          {current && (
            <>
              {button(
                "Nakit giriş",
                async () => setDirection("IN"),
                direction !== "IN",
              )}
              {button(
                "Nakit çıkış",
                async () => setDirection("OUT"),
                direction !== "OUT",
              )}
              {direction && (
                <>
                  {input(
                    `Nakit hareketi tutarı (${currency})`,
                    movementAmount,
                    setMovementAmount,
                  )}
                  {input("Nakit hareketi gerekçesi", movementReason, (value) =>
                    setMovementReason(value.slice(0, 500)),
                  )}
                  {button("Nakit hareketini kaydet", addMovement)}
                </>
              )}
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
          {current &&
            input("Kasa farkı gerekçesi", varianceReason, (value) =>
              setVarianceReason(value.slice(0, 500)),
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
              const reason = varianceReason.trim();
              if (
                current?.expectedClosingMinor != null &&
                amount !== current.expectedClosingMinor &&
                !reason
              ) {
                setMessage("Kasa farkının gerekçesini girin.");
                return;
              }
              await api.request(
                current
                  ? `${base}/${encodeURIComponent(current.id)}/close`
                  : base,
                "POST",
                current
                  ? {
                      countedMinor: amount,
                      ...(reason ? { varianceReason: reason } : {}),
                    }
                  : { amountMinor: amount, currency },
              );
              setDraft("");
              setVarianceReason("");
              setDirection(null);
              setReport(null);
              await reload();
            },
            true,
          )}
          {!!message && <Text accessibilityRole="alert">{message}</Text>}
        </>
      )}
      {input("Rapor tarihi (YYYY-AA-GG)", day, (value) =>
        setDay(value.slice(0, 10)),
      )}
      {button("Günlük kapanış raporunu göster", () => readReport("day"), true)}
      {input("Finans raporu ayı (YYYY-AA)", month, (value) =>
        setMonth(value.slice(0, 7)),
      )}
      {button("Aylık finans raporunu göster", () => readReport("month"), true)}
      {report && (
        <View style={styles.group}>
          <Text style={styles.heading}>
            {report.month ?? report.day} · {report.timezone}
          </Text>
          {report.shifts.map((shift) => (
            <View key={shift.id}>
              <Text>Açan · {shift.openedByName ?? shift.openedById}</Text>
              {shift.closedById && (
                <>
                  <Text>
                    Kapatan · {shift.closedByName ?? shift.closedById}
                  </Text>
                  <Text>
                    Beklenen nakit ·{" "}
                    {formatMinorUnits(
                      shift.expectedClosingMinor ?? undefined,
                      shift.currency,
                    )}
                  </Text>
                  <Text>
                    Sayılan nakit ·{" "}
                    {formatMinorUnits(
                      shift.countedClosingMinor ?? undefined,
                      shift.currency,
                    )}
                  </Text>
                  <Text>
                    Kasa farkı ·{" "}
                    {formatMinorUnits(
                      shift.closingVarianceMinor ?? undefined,
                      shift.currency,
                    )}
                  </Text>
                  {shift.closingVarianceReason && (
                    <Text>{shift.closingVarianceReason}</Text>
                  )}
                </>
              )}
            </View>
          ))}
          {report.totals.map((total) => {
            const money = (amount: string) =>
              formatMinorUnits(amount, total.currency);
            return (
              <View key={total.currency} style={styles.group}>
                <Text style={styles.heading}>{total.currency}</Text>
                {total.tenders.map((row) => (
                  <Text key={row.method ?? "other"}>
                    {row.method ? tenderLabels[row.method] : "Yöntemi kayıtsız"}{" "}
                    · {money(row.collectedMinor)} tahsilat ·{" "}
                    {money(row.refundedMinor)} iade
                  </Text>
                ))}
                <Text>Toplam tahsilat · {money(total.collectedMinor)}</Text>
                <Text>İadeler · {money(total.refundedMinor)}</Text>
                <Text>Kayıtlı indirimler · {money(total.discountMinor)}</Text>
                <Text>
                  Komisyon · {money(total.commissionMinor)} · Platform ücreti ·{" "}
                  {money(total.platformFeeMinor)}
                </Text>
                <Text>
                  {report.month ? "Aylık" : "Günlük"} net gelir ·{" "}
                  {money(total.netMinor)}
                </Text>
                {total.cashInMinor !== undefined &&
                  total.cashOutMinor !== undefined && (
                    <Text>
                      Kasa girişleri · {money(total.cashInMinor)} · Kasa
                      çıkışları · {money(total.cashOutMinor)}
                    </Text>
                  )}
                {total.staff.map((row) => (
                  <Text key={row.actorId ?? "automatic"}>
                    {row.name ?? row.actorId ?? "Otomatik işlem"} ·{" "}
                    {row.ticketCount} adisyon · {money(row.collectedMinor)}{" "}
                    tahsilat · {money(row.refundedMinor)} iade ·{" "}
                    {money(row.cashInMinor)} nakit giriş ·{" "}
                    {money(row.cashOutMinor)} nakit çıkış
                  </Text>
                ))}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { fontWeight: "600" },
});
