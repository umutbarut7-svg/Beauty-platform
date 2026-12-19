import { ProductOrders } from "./ProductOrders";
import { captureLocalProductBarcode } from "./local-product-barcode";
import { deviceBarcodeDecoder } from "./device-barcode";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  salesTicket,
  ApiError,
  formatMinorUnits,
  type bookingBasket,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { createRecoveredTicket } from "./sales-recovery";
import { SalesRecoveryGate, useSalesRecoveryAccess } from "./SalesRecoveryGate";
import {
  readSaleProducts,
  readRetailTickets,
  searchSaleCustomers,
  selectProduct,
  validateSelections,
  type ProductQuote,
  type TicketDraft,
  type SaleTicket,
  type SaleCustomer,
} from "./sales-ticket";
type Props = {
  requestedProducts?: bookingBasket.RequestedProduct[] | null;
  api: MvpApiClient;
  authScopeKey: string;
  businessId: string;
  appointmentId: string | null;
  fixedCustomerId?: string;
  pendingStore: Map<string, TicketDraft>;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onSaved?: () => Promise<void>;
  renderCollection?: (ticketId: string) => ReactNode;
};
export function SalesTicket(props: Props) {
  if (
    !props.authScopeKey.trim() ||
    (props.appointmentId && props.fixedCustomerId !== undefined)
  )
    return null;
  return (
    <SalesRecoveryGate {...props}>
      <Panel
        key={JSON.stringify([
          props.authScopeKey,
          props.businessId,
          props.appointmentId,
          props.fixedCustomerId,
        ])}
        {...props}
      />
    </SalesRecoveryGate>
  );
}
function Panel({
  requestedProducts,
  api,
  authScopeKey,
  businessId,
  appointmentId,
  fixedCustomerId,
  pendingStore,
  busy,
  run,
  onSaved,
  renderCollection,
}: Props) {
  const palette = useOrzellPalette();
  const recoveryAccess = useSalesRecoveryAccess();
  const writable = recoveryAccess?.writable === true;
  const invalidateRecovery = recoveryAccess?.invalidate;
  const scopeKey = JSON.stringify([authScopeKey, businessId, appointmentId]);
  const [products, setProducts] = useState<ProductQuote[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [sku, setSku] = useState("");
  const [discount, setDiscount] = useState("");
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [customerSearch, setCustomerSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [customers, setCustomers] = useState<Awaited<
    ReturnType<typeof searchSaleCustomers>
  > | null>(null);
  const [customer, setCustomer] = useState<SaleCustomer | null>(null);
  const [draft, setDraft] = useState<TicketDraft | null>(null);
  const [uncertain, setUncertain] = useState<TicketDraft | null>(
    () => pendingStore.get(scopeKey) ?? null,
  );
  const [saved, setSaved] = useState<SaleTicket | null>(null);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [history, setHistory] = useState<Awaited<
    ReturnType<typeof readRetailTickets>
  > | null>(null);
  const [message, setMessage] = useState("");
  const epoch = useRef(0),
    locked = useRef(false);
  useEffect(() => {
    setProducts([]);
    setSku("");
    setCounts({});
    setDiscount("");
    setLoaded(false);
    setCursor(null);
    setDraft(null);
    setSaved(null);
    setSelectedTicketId(null);
    setHistory(null);
    setMessage("");
    setCustomerSearch("");
    setAppliedSearch("");
    setCustomers(null);
    setCustomer(null);
    setUncertain(pendingStore.get(scopeKey) ?? null);
    return () => {
      epoch.current++;
      locked.current = false;
    };
  }, [api, pendingStore, scopeKey]);
  async function load(more = false) {
    if (locked.current || pendingStore.has(scopeKey)) return;
    locked.current = true;
    const current = ++epoch.current;
    if (fixedCustomerId !== undefined && !more) {
      setCustomer(null);
      setLoaded(false);
      setProducts([]);
      setCounts({});
      setDraft(null);
    }
    try {
      const fixedCustomer =
        fixedCustomerId !== undefined
          ? await salesTicket.readSaleCustomer(api, businessId, fixedCustomerId)
          : null;
      const result = await readSaleProducts(
        api,
        businessId,
        more ? (cursor ?? undefined) : undefined,
      );
      if (current === epoch.current) {
        if (fixedCustomer) setCustomer(fixedCustomer);
        const ids = new Set(products.map((row) => row.productId));
        setProducts(
          more
            ? [
                ...products,
                ...result.products.filter((p) => !ids.has(p.productId)),
              ]
            : result.products,
        );
        setCursor(result.nextCursor);
        setLoaded(true);
        if (!more) {
          setCounts({});
          setDiscount("");
          setDraft(null);
        }
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  async function findSku(input?: string) {
    if (
      !writable ||
      locked.current ||
      pendingStore.has(scopeKey) ||
      draft ||
      saved ||
      uncertain
    )
      return;
    locked.current = true;
    const current = ++epoch.current;
    try {
      const code =
        input ??
        (deviceBarcodeDecoder
          ? await captureLocalProductBarcode(
              deviceBarcodeDecoder,
              () => current === epoch.current,
            )
          : undefined);
      if (!code || current !== epoch.current) return;
      setSku(code);
      const fixed =
        fixedCustomerId !== undefined && customer?.id !== fixedCustomerId
          ? await salesTicket.readSaleCustomer(api, businessId, fixedCustomerId)
          : null;
      if (current !== epoch.current) return;
      const result = await salesTicket.readSaleProductBySku(
        api,
        businessId,
        code,
      );
      if (current !== epoch.current) return;
      if (fixed) setCustomer(fixed);
      if (result.status === "AVAILABLE") {
        const next = salesTicket.mergeSaleBarcodeQuote(
          products,
          counts,
          result.quote,
        );
        setProducts(next.products);
        setCounts(next.counts);
        setLoaded(true);
        setSku("");
        setMessage(
          next.review
            ? "Ürün bilgisi değişti. Güncel fiyat ve adedi kontrol edin."
            : "Ürün adisyon taslağına alındı. Satış henüz kaydedilmedi.",
        );
      } else {
        if (result.status === "UNAVAILABLE") {
          setProducts((old) =>
            old.filter((p) => p.productId !== result.productId),
          );
          setCounts((old) => ({ ...old, [result.productId]: "" }));
        }
        setMessage(
          result.status === "NOT_FOUND"
            ? "Barkod veya ürün kodu bulunamadı."
            : "Ürün satılamıyor. Birim, fiyat ve stok durumunu kontrol edin.",
        );
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  async function loadHistory(more = false) {
    if (locked.current) return;
    locked.current = true;
    const current = ++epoch.current;
    try {
      const result = await readRetailTickets(
        api,
        businessId,
        more ? (history?.nextCursor ?? undefined) : undefined,
      );
      if (current === epoch.current) {
        const seen = new Set(history?.items.map((row) => row.id) ?? []);
        setHistory({
          items: more
            ? [
                ...(history?.items ?? []),
                ...result.items.filter((row) => !seen.has(row.id)),
              ]
            : result.items,
          nextCursor: result.nextCursor,
        });
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  async function searchCustomers(more = false) {
    if (
      appointmentId ||
      fixedCustomerId !== undefined ||
      locked.current ||
      pendingStore.has(scopeKey) ||
      draft ||
      saved
    )
      return;
    const query = more ? appliedSearch : customerSearch.trim();
    if (more && !customers?.nextPage) return;
    locked.current = true;
    const current = ++epoch.current;
    if (!more) {
      setCustomers(null);
      setCustomer(null);
    }
    try {
      const page = await searchSaleCustomers(
        api,
        businessId,
        query,
        more ? customers!.nextPage! : 1,
      );
      if (current === epoch.current) {
        const seen = new Set(customers?.items.map((c) => c.id) ?? []);
        setCustomers({
          items: more
            ? [
                ...(customers?.items ?? []),
                ...page.items.filter((c) => !seen.has(c.id)),
              ]
            : page.items,
          nextPage: page.nextPage,
        });
        setAppliedSearch(query);
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  function prepare() {
    if (
      !writable ||
      locked.current ||
      pendingStore.has(scopeKey) ||
      saved ||
      !loaded ||
      (fixedCustomerId !== undefined && customer?.id !== fixedCustomerId)
    )
      return;
    try {
      const selections = products
        .filter((p) => counts[p.productId]?.trim())
        .map((p) => selectProduct(p, counts[p.productId]!.trim()));
      validateSelections(selections, !appointmentId);
      setDraft({
        products: selections,
        ...salesTicket.ticketDiscount(discount),
        requestId:
          "ticket-" + Date.now() + "-" + Math.random().toString(36).slice(2),
        ...(!appointmentId && customer
          ? { businessCustomerId: customer.id }
          : {}),
      });
      setMessage("");
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Ürünleri kontrol edin.",
      );
    }
  }
  async function confirm(command: TicketDraft) {
    if (
      !writable ||
      locked.current ||
      (fixedCustomerId !== undefined &&
        command.businessCustomerId !== fixedCustomerId)
    )
      return;
    const existing = pendingStore.get(scopeKey);
    if (existing && JSON.stringify(existing) !== JSON.stringify(command))
      return;
    locked.current = true;
    const current = ++epoch.current;
    setMessage("");
    let dispatched = false;
    try {
      if (fixedCustomerId !== undefined)
        await salesTicket.readSaleCustomer(api, businessId, fixedCustomerId);
      if (current !== epoch.current) return;
      setDraft(null);
      setUncertain(command);
      dispatched = true;
      const result = await createRecoveredTicket(
        api,
        businessId,
        authScopeKey,
        appointmentId,
        command,
      );
      pendingStore.delete(scopeKey);
      if (current === epoch.current) {
        setUncertain(null);
        setSaved(result);
        setHistory(null);
        setCounts({});
        setDiscount("");
        if (!appointmentId) setSelectedTicketId(result.id);
        setMessage("Adisyon kaydı doğrulandı. Tahsilat ayrıca kaydedilir.");
        await onSaved?.();
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      if (current === epoch.current) {
        if (dispatched) {
          invalidateRecovery?.();
          setMessage(
            "Kurtarma kayıtlarını kontrol edin; yeni adisyon açmayın.",
          );
        } else {
          setDraft(null);
          setCustomer(null);
          setLoaded(false);
          setMessage("Müşteri kaydı doğrulanamadı. Adisyon gönderilmedi.");
        }
        throw error;
      }
    } finally {
      if (current === epoch.current) locked.current = false;
    }
  }
  const link = (label: string, action: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={action}
      style={{ paddingVertical: 8, minHeight: 48, justifyContent: "center" }}
    >
      <Text style={{ color: palette.lavender }}>{label}</Text>
    </Pressable>
  );
  const subtotal = salesTicket.productSubtotal(products, counts, discount);
  const stepper = (p: ProductQuote, step: 1 | -1) => {
    const raw = counts[p.productId] ?? "";
    const disabled = busy || salesTicket.changeQuantity(p, raw, step) === raw;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={p.label + (step === 1 ? " artır" : " azalt")}
        disabled={disabled}
        accessibilityState={{ disabled }}
        style={{
          width: 48,
          minHeight: 48,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: 14,
          backgroundColor: palette.raised,
          opacity: disabled ? 0.5 : 1,
        }}
        onPress={() =>
          setCounts((old) => ({
            ...old,
            [p.productId]: salesTicket.changeQuantity(
              p,
              old[p.productId] ?? "",
              step,
            ),
          }))
        }
      >
        <Text style={{ fontSize: 22 }}>{step === 1 ? "+" : "−"}</Text>
      </Pressable>
    );
  };
  const total = (ticket: TicketDraft) =>
    ticket.products
      .reduce(
        (sum, p) =>
          sum +
          BigInt(
            salesTicket.discountedUnit(
              p.expectedUnitAmountMinor,
              ticket.discountPercent,
            ),
          ) *
            BigInt(p.quantity),
        0n,
      )
      .toString();
  const lines = (ticket: SaleTicket) =>
    ticket.lines.map((line) => (
      <Text key={line.position}>
        {line.label} · {line.quantity} ×{" "}
        {formatMinorUnits(line.unitAmountMinor, "TRY")}
        {line.returnedQuantity ? " · İade: " + line.returnedQuantity : ""}
      </Text>
    ));
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ fontSize: 18, fontWeight: "600" }}>
        {appointmentId
          ? "Hizmet ve ürün adisyonu oluştur"
          : "Perakende ürün satışı"}
      </Text>
      <Text>
        Onaylanan ürünler stoktan düşülür. Bu işlem tahsilat veya fatura
        düzenlemez.
      </Text>
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {writable && !saved && !draft && !uncertain && (
        <>
          {fixedCustomerId !== undefined && (
            <Text>
              Müşteri:{" "}
              {customer?.label ?? "Müşteri kaydı doğrulanmayı bekliyor"}
            </Text>
          )}
          {!appointmentId && fixedCustomerId === undefined && (
            <>
              <Text>Müşteri: {customer?.label ?? "Anonim satış"}</Text>
              <TextInput
                accessibilityLabel="CRM müşteri arama"
                placeholder="Ad, soyad, telefon veya e-posta"
                value={customerSearch}
                maxLength={100}
                editable={!busy}
                onChangeText={(value) => {
                  if (locked.current) return;
                  setCustomerSearch(value);
                  setCustomers(null);
                  setCustomer(null);
                }}
                style={{
                  color: palette.text,
                  borderColor: palette.border,
                  borderWidth: 1,
                  padding: 8,
                }}
              />
              {link(
                "CRM müşterisi ara",
                () => void run(() => searchCustomers()),
              )}
              {customers && !customers.items.length && (
                <Text>Müşteri bulunamadı.</Text>
              )}
              {customers?.items.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: customer?.id === c.id }}
                  disabled={busy}
                  onPress={() => setCustomer(c)}
                  style={{
                    padding: 8,
                    backgroundColor:
                      customer?.id === c.id ? palette.raised : palette.surface,
                  }}
                >
                  <Text>{c.label}</Text>
                </Pressable>
              ))}
              {customers?.nextPage &&
                link(
                  "Daha fazla müşteri",
                  () => void run(() => searchCustomers(true)),
                )}
              {customer &&
                link("Müşteri bağlantısını kaldır", () => setCustomer(null))}
            </>
          )}
          <TextInput
            accessibilityLabel="Satış ürünü barkod veya kodu"
            placeholder="Barkod veya ürün kodu"
            placeholderTextColor={palette.muted}
            value={sku}
            onChangeText={setSku}
            onSubmitEditing={() => {
              if (!busy && sku.trim()) void run(() => findSku(sku));
            }}
            editable={!busy}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={64}
            style={{
              color: palette.text,
              borderColor: palette.border,
              borderWidth: 1,
              borderRadius: 12,
              minHeight: 48,
              padding: 12,
            }}
          />
          {link(
            "Barkodla ürün bul",
            () => void run(() => findSku(sku)),
            !sku.trim(),
          )}
          {deviceBarcodeDecoder &&
            link("Barkodu fotoğraftan oku", () => void run(() => findSku()))}
          {link(
            loaded
              ? "Seçimleri sıfırla ve ürünleri yenile"
              : "Satılabilir ürünleri yükle",
            () => void run(() => load()),
          )}
          {appointmentId &&
            requestedProducts?.map((line) => {
              const offer = salesTicket.requestedDelivery(line, products);
              return (
                <View key={line.productId} style={{ gap: 4 }}>
                  <Text>
                    Talep · {line.name}
                    {line.variantLabel ? " · " + line.variantLabel : ""} ×{" "}
                    {line.quantity}
                  </Text>
                  {offer.quantity ? (
                    <Pressable
                      disabled={busy || !writable}
                      accessibilityRole="button"
                      onPress={() =>
                        setCounts((old) => ({
                          ...old,
                          [line.productId]: offer.quantity!,
                        }))
                      }
                      style={{ paddingVertical: 12 }}
                    >
                      <Text style={{ color: palette.lavender }}>
                        Teslim edilen {line.quantity} adedi taslağa al
                      </Text>
                    </Pressable>
                  ) : (
                    <Text>{offer.notice}</Text>
                  )}
                </View>
              );
            })}
          {loaded && !products.length && (
            <Text>Satılabilir TRY birim ürünü bulunamadı.</Text>
          )}
          {products.map((p) => (
            <View key={p.productId} style={{ gap: 4 }}>
              <Text>
                {p.label}
                {p.variantLabel ? " · " + p.variantLabel : ""} ·{" "}
                {formatMinorUnits(p.unitAmountMinor, "TRY")} · Stok:{" "}
                {p.stock.toString()}
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {stepper(p, -1)}
                <TextInput
                  accessibilityLabel={p.label + " satış adedi"}
                  placeholder="Adet"
                  placeholderTextColor={palette.muted}
                  keyboardType="number-pad"
                  maxLength={4}
                  editable={!busy}
                  value={counts[p.productId] ?? ""}
                  onChangeText={(value) =>
                    setCounts((old) => ({ ...old, [p.productId]: value }))
                  }
                  style={{
                    flex: 1,
                    textAlign: "center",
                    borderRadius: 12,
                    color: palette.text,
                    borderColor: palette.border,
                    borderWidth: 1,
                    padding: 8,
                  }}
                />
                {stepper(p, 1)}
              </View>
            </View>
          ))}
          {cursor &&
            link("Diğer ürünleri yükle", () => void run(() => load(true)))}
          {loaded && (
            <TextInput
              accessibilityLabel="Adisyon indirimi yüzde"
              value={discount}
              onChangeText={setDiscount}
              placeholder="Adisyon indirimi % (isteğe bağlı)"
              keyboardType="number-pad"
              maxLength={2}
              editable={!busy}
              style={{
                color: palette.text,
                padding: 10,
                borderWidth: 1,
                borderColor: palette.border,
              }}
            />
          )}
          {subtotal && (
            <Text
              accessibilityLiveRegion="polite"
              style={{ color: palette.lavender, fontWeight: "600" }}
            >
              Ürün ara toplamı · {subtotal.units} adet ·{" "}
              {formatMinorUnits(subtotal.amountMinor, "TRY")}
            </Text>
          )}
          {loaded &&
            (fixedCustomerId === undefined ||
              customer?.id === fixedCustomerId) &&
            link("Adisyonu hazırla", prepare)}
        </>
      )}
      {writable && draft && (
        <>
          {!appointmentId && (
            <Text>
              Müşteri:{" "}
              {draft.businessCustomerId
                ? (customer?.label ?? draft.businessCustomerId)
                : "Anonim satış"}
            </Text>
          )}
          {draft.discountPercent && (
            <Text>Adisyon indirimi %{draft.discountPercent}</Text>
          )}
          {draft.products.map((p) => (
            <Text key={p.productId}>
              {products.find((row) => row.productId === p.productId)?.label ??
                "Ürün"}{" "}
              · {p.quantity} ×{" "}
              {formatMinorUnits(
                salesTicket.discountedUnit(
                  p.expectedUnitAmountMinor,
                  draft.discountPercent,
                ),
                "TRY",
              )}
            </Text>
          ))}
          <Text>
            Ürün toplamı: {formatMinorUnits(total(draft), "TRY")}
            {appointmentId ? " (hizmet bedeli hariç)" : ""}
          </Text>
          {link(
            "Adisyonu onayla ve oluştur",
            () => void run(() => confirm(draft)),
          )}
          {link("Vazgeç", () => setDraft(null))}
        </>
      )}
      {writable &&
        uncertain &&
        (fixedCustomerId === undefined ||
          uncertain.businessCustomerId === fixedCustomerId) && (
          <>
            {link(
              "Aynı adisyon isteğini doğrula",
              () => void run(() => confirm(uncertain)),
            )}
          </>
        )}
      {saved && (
        <>
          {saved.discountPercent && (
            <Text>
              İndirim %{saved.discountPercent} ·{" "}
              {formatMinorUnits(saved.discountMinor, "TRY")}
            </Text>
          )}
          {lines(saved)}
          {writable &&
            !appointmentId &&
            fixedCustomerId === undefined &&
            link("Yeni satış hazırla", () => {
              setSaved(null);
              setLoaded(false);
              setProducts([]);
              setCursor(null);
              setCounts({});
              setDiscount("");
              setCustomer(null);
              setCustomerSearch("");
              setCustomers(null);
              setAppliedSearch("");
            })}
        </>
      )}
      {!appointmentId && (
        <>
          {fixedCustomerId === undefined && (
            <>
              <ProductOrders
                api={api}
                mode="staff"
                businessId={businessId}
                run={run}
                busy={busy || !!draft || !!uncertain}
                writable={writable}
                openTicket={async (id) => setSelectedTicketId(id)}
              />
              {link(
                "Perakende adisyon geçmişini yükle",
                () => void run(() => loadHistory()),
              )}
              {history?.items.map((row) => (
                <View key={row.id} style={{ gap: 4 }}>
                  <Text>{new Date(row.createdAt).toLocaleString("tr-TR")}</Text>
                  {row.ticket ? (
                    <>
                      {lines(row.ticket)}
                      {link("Bu adisyonun tahsilatını aç", () =>
                        setSelectedTicketId(row.id),
                      )}
                    </>
                  ) : (
                    <Text>
                      Diğer para birimindeki adisyon; detay henüz
                      desteklenmiyor.
                    </Text>
                  )}
                </View>
              ))}
              {history?.nextCursor &&
                link(
                  "Daha eski adisyonlar",
                  () => void run(() => loadHistory(true)),
                )}
            </>
          )}
          {saved &&
            link("Son adisyonun tahsilatını aç", () =>
              setSelectedTicketId(saved.id),
            )}
          {selectedTicketId && renderCollection && (
            <View key={selectedTicketId} style={{ gap: 10 }}>
              {link("Tahsilat detayını kapat", () => setSelectedTicketId(null))}
              {renderCollection(selectedTicketId)}
            </View>
          )}
        </>
      )}
    </View>
  );
}
