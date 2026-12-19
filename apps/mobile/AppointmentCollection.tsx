import { ApiError } from "@beauty-platform/types";
import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  appointmentCollection as col,
  formatMinorUnits,
  type bookingBasket,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { tryMinor } from "./financial-cash";
import { submitSalesRecovery } from "./sales-recovery";
import { SalesRecoveryGate, useSalesRecoveryAccess } from "./SalesRecoveryGate";
import { InvoiceHandoff } from "./InvoiceHandoff";
import { SalesTicket } from "./SalesTicket";
import { TicketReturn, type PendingReturn } from "./TicketReturn";
import type { TicketDraft } from "./sales-ticket";
import {
  METHODS,
  readAppointmentCollection,
  readAppointmentCheckout,
  type CollectionSnapshot,
  type CollectionCommand,
  type Method,
} from "./appointment-collection";
type Props = {
  requestedProducts?: bookingBasket.RequestedProduct[] | null;
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  appointmentId: string;
  retail?: boolean;
  retailCustomerId?: string;
  pendingStore: Map<string, CollectionCommand>;
  ticketStore: Map<string, TicketDraft>;
  returnStore: Map<string, PendingReturn>;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const names: Record<Method, string> = {
  CASH: "Nakit",
  POS: "POS",
  BANK_TRANSFER: "Havale",
};
export function AppointmentCollection(props: Props) {
  if (
    !props.authScopeKey.trim() ||
    (!props.retail && props.retailCustomerId !== undefined)
  )
    return null;
  return (
    <Checkout
      key={JSON.stringify([
        props.authScopeKey,
        props.businessId,
        props.retail,
        props.appointmentId,
        props.retailCustomerId,
      ])}
      {...props}
    />
  );
}

function Checkout(props: Props) {
  const palette = useOrzellPalette();
  const [entry, setEntry] = useState<Awaited<
    ReturnType<typeof readAppointmentCheckout>
  > | null>(null);
  if (!props.retail && !entry)
    return (
      <Pressable
        accessibilityRole="button"
        disabled={props.busy}
        onPress={() =>
          void props.run(async () => {
            setEntry(
              await readAppointmentCheckout(
                props.api,
                {
                  businessId: props.businessId,
                  appointmentId: props.appointmentId,
                },
                props.authScopeKey,
              ),
            );
          })
        }
        style={{ paddingVertical: 8, minHeight: 48, justifyContent: "center" }}
      >
        <Text style={{ color: palette.lavender }}>Adisyon ve tahsilatı aç</Text>
      </Pressable>
    );
  return (
    <SalesRecoveryGate {...props} initialJournal={entry?.journal}>
      <Panel {...props} initialCollection={entry?.collection} />
    </SalesRecoveryGate>
  );
}
function Panel({
  requestedProducts,
  api,
  authScopeKey,
  businessId,
  appointmentId,
  retail = false,
  retailCustomerId,
  pendingStore,
  ticketStore,
  returnStore,
  busy,
  run,
  initialCollection,
}: Props & { initialCollection?: CollectionSnapshot }) {
  const palette = useOrzellPalette();
  const recoveryAccess = useSalesRecoveryAccess();
  const writable = recoveryAccess?.writable === true;
  const invalidateRecovery = recoveryAccess?.invalidate;
  const scope = retail
    ? {
        businessId,
        ticketId: appointmentId,
        retail: true as const,
        ...(retailCustomerId !== undefined
          ? { expectedCustomerId: retailCustomerId }
          : {}),
      }
    : { businessId, appointmentId };
  const scopeKey = JSON.stringify(
    retail
      ? [authScopeKey, businessId, "retail", appointmentId]
      : [authScopeKey, businessId, appointmentId],
  );
  const ticketPending = () => !retail && ticketStore.has(scopeKey);
  const initialData =
    recoveryAccess?.revision === 0 ? (initialCollection ?? null) : null;
  const [data, setData] = useState<CollectionSnapshot | null>(initialData);
  const [returnRevision, setReturnRevision] = useState(0);
  // Revision updates visibility; write guards always read the current map.
  void returnRevision;
  const returnPending = () =>
    !!data?.ticket &&
    returnStore.has(JSON.stringify([authScopeKey, businessId, data.ticket.id]));
  const [method, setMethod] = useState<Method | null>(null);
  const [amount, setAmount] = useState("");
  const [draft, setDraft] = useState<CollectionCommand | null>(null);
  const [uncertain, setUncertain] = useState<CollectionCommand | null>(
    () => pendingStore.get(scopeKey) ?? null,
  );
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setData(initialData);
    setDraft(null);
    setAmount("");
    setMethod(null);
    setMessage("");
    setUncertain(pendingStore.get(scopeKey) ?? null);
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, initialData, pendingStore, scopeKey]);
  async function refresh(verified = "") {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    setData(null);
    setDraft(null);
    setMethod(null);
    setAmount("");
    try {
      const next = await readAppointmentCollection(api, scope);
      if (current === epoch.current) {
        setData(next);
        setMessage(verified);
      }
    } catch (error) {
      if (!verified || (error instanceof ApiError && error.status === 401))
        throw error;
      if (current === epoch.current)
        setMessage(
          verified +
            " Güncel bakiye yüklenemedi. İşlemi tekrarlamadan adisyon ve tahsilatı yenileyin.",
        );
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  function prepare(full = false) {
    if (!method) return;
    if (
      !writable ||
      !data ||
      data.currency !== "TRY" ||
      locked.current ||
      pendingStore.has(scopeKey) ||
      ticketPending() ||
      returnPending()
    )
      return;
    try {
      const amountMinor = full ? data.remainingMinor : tryMinor(amount, true);
      if (BigInt(amountMinor) <= 0n) return;
      if (BigInt(amountMinor) > BigInt(data.remainingMinor))
        throw new Error("Tutar kalan tahsilatı aşamaz.");
      // A fresh key is created for each explicitly prepared, distinct payment.
      const requestId =
        "collection-" + Date.now() + "-" + Math.random().toString(36).slice(2);
      setDraft({ method, amountMinor, requestId });
      setMethod(null);
      setMessage("");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Tutar geçersiz.");
    }
  }
  async function confirm(command: CollectionCommand) {
    if (
      !writable ||
      locked.current ||
      ticketPending() ||
      returnPending() ||
      (retailCustomerId !== undefined && !data)
    )
      return;
    const existing = pendingStore.get(scopeKey);
    if (existing && JSON.stringify(existing) !== JSON.stringify(command))
      return;
    locked.current = true;
    const current = ++epoch.current;
    // Durable journal is authoritative; do not create a second local-only hold.
    setUncertain(command);
    setDraft(null);
    setData(null);
    setMessage("");
    let receiptVerified = false;
    try {
      await submitSalesRecovery(
        api,
        businessId,
        authScopeKey,
        command.requestId,
        {
          kind: "collection",
          saleId: appointmentId,
          retail,
          method: command.method,
          amountMinor: command.amountMinor,
        },
      );
      // Only a verified receipt clears the exact pending request.
      receiptVerified = true;
      pendingStore.delete(scopeKey);
      if (current === epoch.current) {
        setUncertain(null);
        setAmount("");
        setMessage("Tahsilat kaydı doğrulandı.");
        const next = await readAppointmentCollection(api, scope);
        if (current === epoch.current) setData(next);
      }
    } catch (error) {
      if (current === epoch.current) {
        if (receiptVerified) {
          setMessage(
            "Tahsilat kaydı doğrulandı. Güncel bakiye yüklenemedi. Ödemeyi tekrarlamayın. Adisyon ve tahsilatı yenileyin.",
          );
          if (error instanceof ApiError && error.status === 401) throw error;
          return;
        }
        invalidateRecovery?.();
        setMessage(
          "Kurtarma kayıtlarını kontrol edin; yeni tahsilat yapmayın.",
        );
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
      style={{ paddingVertical: 8, minHeight: 48, justifyContent: "center" }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  const money = (value: string, currency: string) =>
    currency === "TRY"
      ? formatMinorUnits(value, currency)
      : value + " " + currency + " (alt birim)";
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        {retail ? "Perakende tahsilat" : "Adisyon ve tahsilat"}
      </Text>
      <Text>
        Burada gerçekleşmiş nakit, POS veya havale ödemesi kaydedilir. Bankaya
        ödeme talimatı gönderilmez.
      </Text>
      {link("Adisyon ve tahsilatı yenile", () => void run(refresh))}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {data && (
        <>
          <Text>
            Kalan tahsilat: {money(data.remainingMinor, data.currency)}
          </Text>
          <Text>
            {data.ticket ? "Adisyon satırları" : "Henüz adisyon kaydı yok."}
          </Text>
          {writable &&
            !retail &&
            (!data.ticket || ticketPending()) &&
            !uncertain &&
            !draft &&
            data.currency === "TRY" && (
              <SalesTicket
                api={api}
                authScopeKey={authScopeKey}
                businessId={businessId}
                appointmentId={appointmentId}
                requestedProducts={requestedProducts}
                pendingStore={ticketStore}
                busy={busy}
                run={run}
                onSaved={() =>
                  refresh(
                    "Adisyon kaydı doğrulandı. Tahsilat ayrıca kaydedilir.",
                  )
                }
              />
            )}
          {data.ticket?.discountPercent && (
            <Text>
              Adisyon indirimi %{data.ticket.discountPercent} ·{" "}
              {formatMinorUnits(data.ticket.discountMinor, "TRY")}
            </Text>
          )}
          {data.ticket?.lines.map((line) => (
            <Text key={line.position}>
              {line.label} · {line.quantity} ×{" "}
              {money(line.unitAmountMinor, data.currency)}
              {line.returnedQuantity
                ? " · İade edilen adet: " + line.returnedQuantity
                : ""}
            </Text>
          ))}
          {writable &&
            data.ticket &&
            data.currency === "TRY" &&
            !uncertain &&
            !draft &&
            !ticketPending() && (
              <TicketReturn
                key={data.ticket.id}
                api={api}
                authScopeKey={authScopeKey}
                scope={scope}
                ticketId={data.ticket.id}
                pendingStore={returnStore}
                onPendingChange={() => setReturnRevision((n) => n + 1)}
                busy={busy}
                run={run}
                onSaved={() => refresh("İade kaydı doğrulandı.")}
              />
            )}
          {data.ticket && data.currency === "TRY" && (
            <InvoiceHandoff
              key={JSON.stringify([
                authScopeKey,
                businessId,
                data.ticket.id,
                data.ticket.lines.map((line) => line.returnedQuantity),
              ])}
              api={api}
              businessId={businessId}
              ticketId={data.ticket.id}
              busy={busy}
              run={run}
            />
          )}
          <Text>Son tahsilat kayıtları (iade hariç)</Text>
          {data.items.map((row) => (
            <View key={row.id + ":" + (row.revision ?? 0)}>
              <Text>
                {row.method ? names[row.method] : "Yöntem bilinmiyor"} ·{" "}
                {money(row.amountMinor, data.currency)}
              </Text>
              {scope && row.method && data.currency === "TRY" && (
                <Correction
                  api={api}
                  scope={scope}
                  row={row}
                  busy={busy}
                  run={run}
                  writable={
                    writable &&
                    !draft &&
                    !uncertain &&
                    !ticketPending() &&
                    !returnPending()
                  }
                  refresh={refresh}
                />
              )}
            </View>
          ))}
          {data.currency !== "TRY" ? (
            <Text>Bu para biriminde manuel tahsilat henüz etkin değil.</Text>
          ) : (
            writable &&
            !uncertain &&
            !draft &&
            !ticketPending() &&
            !returnPending() &&
            BigInt(data.remainingMinor) > 0n && (
              <>
                <Text>Ödeme yöntemi seçin</Text>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  {METHODS.map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: method === value }}
                      disabled={busy}
                      onPress={() => setMethod(value)}
                      style={{
                        padding: 10,
                        backgroundColor:
                          value === method ? palette.raised : palette.surface,
                      }}
                    >
                      <Text>{names[value]}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  accessibilityLabel="Tahsilat tutarı TL"
                  placeholder="Tahsilat tutarı (TL)"
                  value={amount}
                  onChangeText={setAmount}
                  keyboardType="decimal-pad"
                  maxLength={20}
                  editable={!busy}
                  style={{
                    padding: 10,
                    color: palette.text,
                    borderWidth: 1,
                    borderColor: palette.border,
                  }}
                />
                {method && (
                  <>
                    {link("Tahsilatı hazırla", () => prepare())}
                    {link("Kalan tutarın tamamını hazırla", () =>
                      prepare(true),
                    )}
                  </>
                )}
              </>
            )
          )}
        </>
      )}
      {writable && draft && (
        <>
          <Text>
            {names[draft.method]} · {formatMinorUnits(draft.amountMinor, "TRY")}
          </Text>
          <Text>Bu tutarın gerçekten tahsil edildiğini doğrulayın.</Text>
          {link(
            "Tahsilat kaydını onayla",
            () => void run(() => confirm(draft)),
          )}
          {link("Vazgeç", () => setDraft(null))}
        </>
      )}
      {writable && uncertain && (retailCustomerId === undefined || !!data) && (
        <>
          <Text>
            Bekleyen doğrulama: {names[uncertain.method]} ·{" "}
            {formatMinorUnits(uncertain.amountMinor, "TRY")}
          </Text>
          <Text>
            Yalnızca aynı işlem anahtarı ile aynı kaydı doğrulayabilirsiniz.
            Yeni ödeme yapmayın.
          </Text>
          {link(
            "Aynı kaydı doğrulamayı dene",
            () => void run(() => confirm(uncertain)),
          )}
        </>
      )}
    </View>
  );
}

function Correction({
  api,
  scope,
  row,
  busy,
  run,
  writable,
  refresh,
}: {
  api: MvpApiClient;
  scope: col.CollectionScope;
  row: col.PaymentRow;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  writable: boolean;
  refresh: (verified?: string) => Promise<void>;
}) {
  const palette = useOrzellPalette();
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState<col.CorrectionHistory | null>(null);
  const [editing, setEditing] = useState(false);
  const locked = useRef(false);
  const button = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={action}
      style={{ paddingVertical: 12, opacity: busy || disabled ? 0.5 : 1 }}
    >
      <Text>{label}</Text>
    </Pressable>
  );
  function load() {
    void run(async () => {
      const page = await col.readCorrections(
        api,
        scope,
        row,
        history?.items.at(-1)?.revision,
      );
      setHistory({
        ...page,
        items: [...(history?.items ?? []), ...page.items],
      });
    });
  }
  function save(method: col.Method) {
    if (locked.current || !writable || busy) return;
    locked.current = true;
    void run(async () => {
      try {
        await col.correctTender(api, scope, row, method, reason);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401))
          await refresh();
        throw error;
      }
      await refresh("Tahsilat yöntemi düzeltildi.");
    }).finally(() => {
      locked.current = false;
    });
  }
  return (
    <View>
      {row.revision && (!history || history.hasMore)
        ? button(history ? "Daha eski düzeltmeler" : "Düzeltme geçmişi", load)
        : null}
      {history?.items.map((item) => (
        <Text key={item.revision}>
          {new Date(item.createdAt).toLocaleString("tr-TR")} · {item.actorId} ·{" "}
          {names[item.priorMethod]} → {names[item.method]} · {item.reason}
        </Text>
      ))}
      {writable &&
        (!editing ? (
          button("Yöntemi düzelt", () => setEditing(true))
        ) : (
          <View>
            <Text>
              Yalnızca kayıt yöntemi değişir. Yeni tahsilat veya iade yapılmaz.
              Nakit için ilk işlemin kasası açık olmalı.
            </Text>
            <TextInput
              accessibilityLabel="Düzeltme nedeni"
              placeholder="Düzeltme nedeni"
              value={reason}
              maxLength={300}
              editable={!busy}
              onChangeText={setReason}
              style={{
                color: palette.text,
                borderColor: palette.border,
                borderWidth: 1,
                padding: 10,
              }}
            />
            {col.METHODS.filter((m) => m !== row.method).map((m) => (
              <View key={m}>
                {button(
                  names[m] + " olarak kaydet",
                  () => save(m),
                  reason.trim().length < 3,
                )}
              </View>
            ))}
            {button("Vazgeç", () => {
              setReason("");
              setEditing(false);
            })}
          </View>
        ))}
    </View>
  );
}
