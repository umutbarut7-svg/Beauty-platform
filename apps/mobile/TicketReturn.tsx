import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  ApiError,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { tryMinor } from "./financial-cash";
import { submitSalesRecovery } from "./sales-recovery";
import { useSalesRecoveryAccess } from "./SalesRecoveryGate";
import {
  readRefundEvidence,
  validateReturn,
  type RefundEvidence,
  type ReturnCommand,
} from "./ticket-return";
import type { CollectionScope } from "./appointment-collection";
export type PendingReturn = {
  command: ReturnCommand;
  refundMinor: string;
  waivedMinor: string;
};
type Props = {
  api: MvpApiClient;
  authScopeKey: string;
  scope: CollectionScope;
  ticketId: string;
  pendingStore: Map<string, PendingReturn>;
  onPendingChange: () => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onSaved: () => Promise<void>;
};
const methodName = { CASH: "Nakit", POS: "POS", BANK_TRANSFER: "Havale" };
const money = (value: string) => formatMinorUnits(value, "TRY");
export function TicketReturn(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <Panel
      key={JSON.stringify([
        props.authScopeKey,
        props.scope.businessId,
        props.ticketId,
      ])}
      {...props}
    />
  );
}
function Panel({
  api,
  authScopeKey,
  scope,
  ticketId,
  pendingStore,
  onPendingChange,
  busy,
  run,
  onSaved,
}: Props) {
  const palette = useOrzellPalette();
  const recoveryAccess = useSalesRecoveryAccess();
  const writable = recoveryAccess?.writable === true;
  const invalidateRecovery = recoveryAccess?.invalidate;
  const scopeKey = JSON.stringify([authScopeKey, scope.businessId, ticketId]);
  const [evidence, setEvidence] = useState<RefundEvidence | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [restock, setRestock] = useState(false);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<PendingReturn | null>(null);
  const [uncertain, setUncertain] = useState<PendingReturn | null>(
    () => pendingStore.get(scopeKey) ?? null,
  );
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setEvidence(null);
    setPosition(null);
    setQuantity("1");
    setReason("");
    setRestock(false);
    setAmounts({});
    setDraft(null);
    setMessage("");
    setUncertain(pendingStore.get(scopeKey) ?? null);
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, pendingStore, scopeKey]);
  async function load() {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setEvidence(null);
    setDraft(null);
    setPosition(null);
    setAmounts({});
    setMessage("");
    try {
      const result = await readRefundEvidence(api, scope, ticketId);
      if (current === epoch.current) setEvidence(result);
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  function prepare() {
    if (
      !writable ||
      locked.current ||
      !evidence ||
      position === null ||
      pendingStore.has(scopeKey)
    )
      return;
    try {
      if (!/^[1-9]\d{0,3}$/.test(quantity) || Number(quantity) > 1000)
        throw new Error("İade adedini kontrol edin.");
      const command: ReturnCommand = {
        requestId:
          "return-" + Date.now() + "-" + Math.random().toString(36).slice(2),
        position,
        quantity: Number(quantity),
        reason: reason.trim(),
        restock,
        allocations: evidence.charges
          .filter((c) => amounts[c.id]?.trim())
          .map((c) => ({
            originalEntryId: c.id,
            amountMinor: tryMinor(amounts[c.id]!, true),
          })),
      };
      const totals = validateReturn(evidence, command);
      setDraft({ command, ...totals });
      setMessage("");
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : "İade bilgilerini kontrol edin.",
      );
    }
  }
  async function confirm(value: PendingReturn) {
    if (!writable || locked.current) return;
    const previous = pendingStore.get(scopeKey);
    if (previous && JSON.stringify(previous) !== JSON.stringify(value)) return;
    locked.current = true;
    const current = ++epoch.current;
    setUncertain(value);
    setDraft(null);
    setEvidence(null);
    setMessage("");
    onPendingChange();
    try {
      const c = value.command;
      await submitSalesRecovery(
        api,
        scope.businessId,
        authScopeKey,
        c.requestId,
        {
          kind: "return",
          ticketId,
          position: c.position,
          quantity: c.quantity,
          restock: c.restock,
          reason: c.reason,
          waivedMinor: value.waivedMinor,
          allocations: c.allocations,
        },
      );
      pendingStore.delete(scopeKey);
      if (current === epoch.current) {
        setUncertain(null);
        setAmounts({});
        setReason("");
        setPosition(null);
        onPendingChange();
        setMessage("İade kaydı doğrulandı.");
        await onSaved();
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      if (current === epoch.current) {
        invalidateRecovery?.();
        setMessage("Kurtarma kayıtlarını kontrol edin; yeni iade yapmayın.");
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const link = (label: string, press: () => void) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={press}
      style={{ paddingVertical: 8 }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  const field = (
    label: string,
    value: string,
    change: (v: string) => void,
    limit: number,
    numeric = false,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={change}
      maxLength={limit}
      editable={!busy}
      keyboardType={numeric ? "decimal-pad" : "default"}
      style={{
        color: palette.text,
        borderWidth: 1,
        borderColor: palette.border,
        padding: 8,
      }}
    />
  );
  const selected = evidence?.ticket.lines.find((l) => l.position === position);
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ fontWeight: "600" }}>Ürün / hizmet iadesi</Text>
      <Text>
        Gerçekleşmiş para iadesini kaydedin veya ödenmemiş tutarı iptal edin.
        Bankaya iade talimatı gönderilmez.
      </Text>
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {link("Güncel iade haklarını yükle", () => void run(load))}
      {writable && evidence && !draft && !uncertain && (
        <>
          <Text>Ödenmemiş bakiye: {money(evidence.unpaidMinor)}</Text>
          {evidence.ticket.lines
            .filter((l) => l.quantity > l.returnedQuantity)
            .map((l) => (
              <Pressable
                key={l.position}
                accessibilityRole="button"
                disabled={busy}
                accessibilityState={{ selected: position === l.position }}
                onPress={() => {
                  setPosition(l.position);
                  setQuantity("1");
                  setRestock(false);
                  setAmounts({});
                }}
                style={{
                  padding: 8,
                  backgroundColor:
                    position === l.position ? palette.raised : palette.surface,
                }}
              >
                <Text>
                  {l.label} · İade edilebilir adet:{" "}
                  {l.quantity - l.returnedQuantity} · {money(l.unitAmountMinor)}
                </Text>
              </Pressable>
            ))}
          {selected && (
            <>
              {field("İade adedi", quantity, setQuantity, 4, true)}
              {field("İade nedeni", reason, setReason, 500)}
              {selected.kind === "PRODUCT" && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: restock }}
                  disabled={busy}
                  onPress={() => setRestock((v) => !v)}
                >
                  <Text>
                    {restock ? "✓" : "○"} Satılabilir ürünü stoğa geri al
                  </Text>
                </Pressable>
              )}
              <Text>
                Gerçek iade tutarını ilgili asıl tahsilata dağıtın. Boş
                bırakılan tahsilattan iade yapılmaz.
              </Text>
              {evidence.charges
                .filter((c) => BigInt(c.refundableMinor) > 0n)
                .map((c) => (
                  <View key={c.id} style={{ gap: 4 }}>
                    <Text>
                      {methodName[c.method]} · {c.id} · İade edilebilir:{" "}
                      {money(c.refundableMinor)}
                    </Text>
                    {field(
                      "İade tutarı (TL)",
                      amounts[c.id] ?? "",
                      (v) => setAmounts((old) => ({ ...old, [c.id]: v })),
                      20,
                      true,
                    )}
                  </View>
                ))}
              {link("İadeyi hazırla", prepare)}
            </>
          )}
        </>
      )}
      {writable && draft && (
        <>
          <Text>
            İade adedi: {draft.command.quantity} · Para iadesi:{" "}
            {money(draft.refundMinor)} · Ödenmemiş iptal:{" "}
            {money(draft.waivedMinor)}
          </Text>
          <Text>
            Stok geri girişi: {draft.command.restock ? "Evet" : "Hayır"} ·
            Neden: {draft.command.reason}
          </Text>
          {draft.command.allocations.map((part) => (
            <Text key={part.originalEntryId}>
              {evidence?.charges.find((c) => c.id === part.originalEntryId)
                ?.method ?? "Ödeme yöntemi doğrulanamadı"}{" "}
              · {part.originalEntryId} · {money(part.amountMinor)}
            </Text>
          ))}
          {link("İade kaydını onayla", () => void run(() => confirm(draft)))}
          {link("Vazgeç", () => setDraft(null))}
        </>
      )}
      {writable && uncertain && (
        <>
          <Text>
            Bekleyen iade: {money(uncertain.refundMinor)} · Ödenmemiş iptal:{" "}
            {money(uncertain.waivedMinor)}. Yeniden para iadesi yapmayın.
          </Text>
          {link(
            "Aynı iade kaydını doğrula",
            () => void run(() => confirm(uncertain)),
          )}
        </>
      )}
    </View>
  );
}
