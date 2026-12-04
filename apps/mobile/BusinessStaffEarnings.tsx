import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { parseCashCount } from "./BusinessCashShift";
import { AppText as Text, formatMinorUnits } from "./ui";

type Method = "CASH" | "BANK_TRANSFER";
type Row = {
  id: string;
  businessId: string;
  staffId: string;
  appointmentId: string | null;
  currency: string;
  amountMinor: string;
  actorId: string;
  reason: string;
  createdAt: string;
  payment: {
    method: Method;
    reference: string;
    actorId: string;
    createdAt: string;
  } | null;
};
type Page = {
  businessId: string;
  staffId: string;
  currency: string;
  items: Row[];
  candidates: Array<{ id: string; label: string; completedAt: string }>;
  nextCursor: string | null;
};
const labels = { CASH: "Nakit", BANK_TRANSFER: "Havale" } as const;

export function BusinessStaffEarnings({
  api,
  businessId,
  staffId,
  canManage,
  active,
  button,
  input,
}: {
  api: MvpApiClient;
  businessId: string;
  staffId: string;
  canManage: boolean;
  active: boolean;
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
  const [page, setPage] = useState<Page | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [method, setMethod] = useState<Method | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const requests = useRef(new Map<string, string>());
  const path = `/businesses/${encodeURIComponent(businessId)}/financial/staff-performance/${encodeURIComponent(staffId)}/earnings`;
  const scoped = (row: Row) =>
    row.businessId === businessId && row.staffId === staffId;

  async function load(after?: string) {
    const result = await api.request<Page>(
      path + (after ? `?after=${encodeURIComponent(after)}` : ""),
    );
    if (
      result.businessId !== businessId ||
      result.staffId !== staffId ||
      result.items.some((row) => !scoped(row))
    )
      throw new Error("Staff earnings scope mismatch");
    setPage((previous) =>
      after && previous
        ? {
            ...result,
            candidates: previous.candidates,
            items: [
              ...previous.items,
              ...result.items.filter(
                (row) => !previous.items.some((old) => old.id === row.id),
              ),
            ],
          }
        : result,
    );
  }

  async function post(suffix: string, payload: object) {
    setMessage("");
    const row = await api.request<Row>(`${path}/${suffix}`, "POST", payload);
    if (!scoped(row)) throw new Error("Staff earning scope mismatch");
    return row;
  }

  return (
    <View style={{ gap: 8 }}>
      {button("Prim ve ödeme geçmişini göster", () => load(), true)}
      {!!message && <Text accessibilityRole="alert">{message}</Text>}
      {page && (
        <>
          {canManage &&
            page.candidates.map((candidate) => (
              <View key={candidate.id}>
                {button(
                  `${candidate.label} · ${new Date(candidate.completedAt).toLocaleString("tr-TR")} · Komisyonu tahakkuk ettir`,
                  async () => {
                    const row = await post(
                      `commission/${encodeURIComponent(candidate.id)}`,
                      {},
                    );
                    if (row.appointmentId !== candidate.id)
                      throw new Error("Commission receipt mismatch");
                    await load();
                  },
                  true,
                )}
              </View>
            ))}
          {canManage && active && (
            <>
              {input(`Prim tutarı (${page.currency})`, amount, setAmount)}
              {input("Prim gerekçesi", reason, (v) =>
                setReason(v.slice(0, 500)),
              )}
              {button("Prim tahakkuku kaydet", async () => {
                const note = reason.trim();
                let minor: string;
                try {
                  minor = parseCashCount(amount, page.currency);
                  if (!note || minor === "0") throw new Error("Invalid bonus");
                } catch {
                  setMessage("Pozitif prim tutarı ve gerekçesi girin.");
                  return;
                }
                const key = JSON.stringify([page.currency, minor, note]);
                const requestId =
                  requests.current.get(key) ??
                  `staff-bonus-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                requests.current.set(key, requestId);
                const row = await post("bonus", {
                  amountMinor: minor,
                  currency: page.currency,
                  reason: note,
                  requestId,
                });
                if (row.appointmentId || row.amountMinor !== minor)
                  throw new Error("Bonus receipt mismatch");
                requests.current.delete(key);
                setAmount("");
                setReason("");
                await load();
              })}
            </>
          )}
          {!page.items.length && (
            <Text>Prim veya komisyon kaydı bulunamadı.</Text>
          )}
          {page.items.map((row) => (
            <View key={row.id} style={{ gap: 6 }}>
              <Text>
                {row.appointmentId ? "Komisyon" : "Prim"} ·{" "}
                {formatMinorUnits(row.amountMinor, row.currency)} · {row.reason}
              </Text>
              <Text>
                {new Date(row.createdAt).toLocaleString("tr-TR")} ·{" "}
                {row.actorId}
              </Text>
              {row.payment ? (
                <Text>
                  Ödendi · {labels[row.payment.method]} ·{" "}
                  {row.payment.reference} ·{" "}
                  {new Date(row.payment.createdAt).toLocaleString("tr-TR")} ·{" "}
                  {row.payment.actorId}
                </Text>
              ) : canManage ? (
                button(
                  "Ödeme kaydını aç",
                  async () => {
                    setSelected(row.id);
                    setReference("");
                    setMethod(null);
                  },
                  true,
                )
              ) : (
                <Text>Ödeme bekliyor</Text>
              )}
              {canManage && selected === row.id && !row.payment && (
                <>
                  <Text>
                    Tam tutarı ödediyseniz yöntem ve belge numarasını kaydedin.
                  </Text>
                  {button(
                    "Nakit ödeme",
                    async () => setMethod("CASH"),
                    method !== "CASH",
                  )}
                  {button(
                    "Havale ödemesi",
                    async () => setMethod("BANK_TRANSFER"),
                    method !== "BANK_TRANSFER",
                  )}
                  {input("Ödeme belgesi numarası", reference, (v) =>
                    setReference(v.slice(0, 128)),
                  )}
                  {method &&
                    button("Gerçekleşen ödemeyi kaydet", async () => {
                      if (!reference.trim()) {
                        setMessage("Ödeme belgesi numarasını girin.");
                        return;
                      }
                      const result = await post(
                        `${encodeURIComponent(row.id)}/payment`,
                        { method, reference: reference.trim() },
                      );
                      if (
                        result.id !== row.id ||
                        result.payment?.method !== method ||
                        result.amountMinor !== row.amountMinor
                      )
                        throw new Error("Payment receipt mismatch");
                      setSelected(null);
                      await load();
                    })}
                </>
              )}
            </View>
          ))}
          {page.nextCursor &&
            button(
              "Daha eski personel hareketleri",
              () => load(page.nextCursor!),
              true,
            )}
        </>
      )}
    </View>
  );
}
