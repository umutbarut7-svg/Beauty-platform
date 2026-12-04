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
  actorName?: string | null;
  createdAt?: string;
};
type DrawerHistory = {
  businessId: string;
  shiftId: string;
  currency: string;
  items: Movement[];
  nextCursor: string | null;
};
type DailyClose = {
  businessId: string;
  day: string;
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
  const [report, setReport] = useState<DailyClose | null>(null);
  const [history, setHistory] = useState<DrawerHistory | null>(null);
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
    setHistory(null);
    await reload();
  }

  async function readHistory(shiftId: string, after?: string) {
    if (!after) setHistory(null);
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const result = await api.request<DrawerHistory>(
      `${base}/${encodeURIComponent(shiftId)}/movements${query}`,
    );
    if (
      result.businessId !== businessId ||
      result.shiftId !== shiftId ||
      result.items.some(
        (row) =>
          row.businessId !== businessId ||
          row.shiftId !== shiftId ||
          row.currency !== result.currency,
      )
    )
      throw new Error("Drawer history scope mismatch");
    setHistory((previous) => ({
      ...result,
      items:
        after && previous?.shiftId === shiftId
          ? [
              ...previous.items,
              ...result.items.filter(
                (item) => !previous.items.some((row) => row.id === item.id),
              ),
            ]
          : result.items,
    }));
  }
  async function readReport() {
    const date = day.trim();
    setReport(null);
    const next = await api.request<DailyClose>(
      `/businesses/${encodeURIComponent(businessId)}/financial/daily-close${date ? `?day=${encodeURIComponent(date)}` : ""}`,
    );
    if (
      next.businessId !== businessId ||
      (date && next.day !== date) ||
      next.shifts.some((shift) => shift.businessId !== businessId)
    )
      throw new Error("Daily closing scope mismatch");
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
      {history && (
        <View style={styles.group}>
          <Text style={styles.heading}>Kasa hareketi geçmişi</Text>
          {button(
            "Hareket geçmişini kapat",
            async () => setHistory(null),
            true,
          )}
          {!history.items.length && (
            <Text>Bu vardiyada nakit giriş veya çıkış kaydı yok.</Text>
          )}
          {history.items.map((row) => (
            <Text key={row.id}>
              {row.direction === "IN" ? "Nakit giriş" : "Nakit çıkış"} ·{" "}
              {formatMinorUnits(row.amountMinor, row.currency)} · {row.reason} ·{" "}
              {row.actorName ?? row.actorId}
              {row.createdAt
                ? ` · ${new Date(row.createdAt).toLocaleString("tr-TR")}`
                : ""}
            </Text>
          ))}
          {history.nextCursor &&
            button(
              "Daha eski kasa hareketleri",
              () => readHistory(history.shiftId, history.nextCursor!),
              true,
            )}
        </View>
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
          {history?.shiftId !== (current ?? last)?.id &&
            snapshot.movements?.map((row) => (
              <Text key={row.id}>
                {row.direction === "IN" ? "Nakit giriş" : "Nakit çıkış"} ·{" "}
                {formatMinorUnits(row.amountMinor, row.currency)} · {row.reason}{" "}
                · {row.actorId}
              </Text>
            ))}
          {(current ?? last) &&
            button(
              "Kasa hareketi geçmişini göster",
              () => readHistory((current ?? last)!.id),
              true,
            )}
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
      {button("Günlük kapanış raporunu göster", readReport, true)}
      {report && (
        <View style={styles.group}>
          <Text style={styles.heading}>
            {report.day} · {report.timezone}
          </Text>
          {report.shifts.map((shift) => (
            <View key={shift.id}>
              {button(
                "Vardiyanın kasa hareketlerini göster",
                () => readHistory(shift.id),
                true,
              )}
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
                <Text>Günlük net gelir · {money(total.netMinor)}</Text>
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
