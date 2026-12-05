import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import {
  ApiError,
  type CatalogProduct,
  type MvpApiClient,
  type ProductPage,
} from "@beauty-platform/types";
import { parseCashCount } from "./BusinessCashShift";
import {
  listBusinessCustomers,
  type BusinessCustomer,
} from "./src/business-customers";
import { AppText as Text, formatMinorUnits } from "./ui";

const methods = { CASH: "Nakit", POS: "POS", BANK_TRANSFER: "Havale" } as const;
type Method = keyof typeof methods;
type Ticket = {
  id: string;
  businessId: string;
  appointmentId: string | null;
  retailRequestId?: string | null;
  businessCustomerId?: string | null;
  currency: string;
  lines: Array<{
    position: number;
    kind: string;
    label: string;
    quantity: number;
    returnedQuantity?: number;
    unitAmountMinor: string;
  }>;
};
type Receipt = {
  id: string;
  businessId: string;
  appointmentId?: string;
  ticketId?: string;
  amountMinor: string;
  currency: string;
  method: Method | null;
};

function saleCustomerLabel(customer: BusinessCustomer) {
  const name = [customer.firstName, customer.lastName]
    .filter(Boolean)
    .join(" ");
  const identifier = customer.phone || customer.email || customer.accountEmail;
  return [name, identifier].filter(Boolean).join(" · ") || customer.id;
}

export function AppointmentCollection({
  api,
  businessId,
  appointmentId,
  button,
  input,
}: {
  api: MvpApiClient;
  input: (
    label: string,
    value: string,
    change: (value: string) => void,
  ) => ReactNode;
  businessId: string;
  appointmentId?: string;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
}) {
  const retail = appointmentId === undefined;
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerOptions, setCustomerOptions] = useState<BusinessCustomer[]>(
    [],
  );
  const [saleCustomer, setSaleCustomer] = useState<BusinessCustomer | null>(
    null,
  );
  const [searchedCustomer, setSearchedCustomer] = useState(false);
  const [recent, setRecent] = useState<Ticket[]>([]);
  const [nextSale, setNextSale] = useState<string | null>(null);
  const retailKey = useRef<{ fingerprint: string; requestId: string } | null>(
    null,
  );
  const [ticket, setTicket] = useState<Ticket | null | undefined>(undefined);
  const [items, setItems] = useState<Receipt[] | null>(null);
  const [returnLine, setReturnLine] = useState<Ticket["lines"][number] | null>(
    null,
  );
  const [returnQuantity, setReturnQuantity] = useState("");
  const [returnReason, setReturnReason] = useState("");
  const [restock, setRestock] = useState(false);
  const [returnAmounts, setReturnAmounts] = useState<Record<string, string>>(
    {},
  );
  const [returnMessage, setReturnMessage] = useState("");
  const lineReturnKeys = useRef(new Map<string, string>());
  const [refundTarget, setRefundTarget] = useState<Receipt | null>(null);
  const [refundDraft, setRefundDraft] = useState("");
  const [refundMessage, setRefundMessage] = useState("");
  const refundKeys = useRef(new Map<string, string>());
  const [balance, setBalance] = useState<{
    currency: string;
    remainingMinor: string;
  } | null>(null);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [nextProduct, setNextProduct] = useState<string | null>(null);
  const [productDrafts, setProductDrafts] = useState<Record<string, string>>(
    {},
  );
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const requestKeys = useRef(new Map<string, string>());
  const [method, setMethod] = useState<Method | null>(null);
  const financialPath = `/businesses/${encodeURIComponent(businessId)}/financial`;
  const retailPath = `${financialPath}/retail-tickets`;
  const appointmentPath = `${financialPath}/appointments/${encodeURIComponent(appointmentId ?? "")}`;
  const path = retail
    ? `${retailPath}/${encodeURIComponent(ticket?.id ?? "")}/collection`
    : `${appointmentPath}/collection`;
  const ticketPath = `${appointmentPath}/ticket`;
  async function loadTicket(
    method: "GET" | "POST",
    products?: Array<{ productId: string; quantity: number }>,
  ) {
    const value = await api.request<{ ticket: Ticket | null }>(
      ticketPath,
      method,
      products && { products },
    );
    if (
      value.ticket &&
      (value.ticket.businessId !== businessId ||
        value.ticket.appointmentId !== appointmentId)
    )
      throw new Error("Appointment ticket scope mismatch");
    setTicket(value.ticket);
  }
  async function loadProducts(after?: string) {
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const page = await api.request<ProductPage<CatalogProduct>>(
      `/businesses/${encodeURIComponent(businessId)}/products${query}`,
    );
    setCatalog((current) => [
      ...(after ? current : []),
      ...page.items.filter(
        (product) =>
          product.isActive &&
          product.unit === "UNIT" &&
          (!after || !current.some((item) => item.id === product.id)),
      ),
    ]);
    setNextProduct(page.nextCursor);
  }
  async function saveMixedTicket() {
    const selected = Object.entries(productDrafts).filter(
      ([, quantity]) => quantity !== "",
    );
    if (
      !selected.length ||
      selected.length > 20 ||
      selected.some(([, quantity]) => !/^(?:[1-9]\d{0,2}|1000)$/.test(quantity))
    ) {
      setMessage("En fazla 20 ürün seçin ve her biri için 1–1000 adet girin.");
      return;
    }
    setMessage("");
    const products = selected.map(([productId, quantity]) => ({
      productId,
      quantity: Number(quantity),
    }));
    if (!retail) {
      await loadTicket("POST", products);
      await refresh();
      return;
    }
    const currencies = new Set(
      products.map(
        ({ productId }) =>
          catalog.find((product) => product.id === productId)?.currency,
      ),
    );
    const [currency] = currencies;
    if (!currency || currencies.size !== 1) {
      setMessage("Aynı para birimindeki ürünleri seçin.");
      return;
    }
    const customerId = saleCustomer?.id;
    const fingerprint = JSON.stringify([currency, products, customerId]);
    if (retailKey.current && retailKey.current.fingerprint !== fingerprint) {
      setMessage(
        "Önce önceki satış kaydını kontrol edin veya aynı ürünlerle tekrar gönderin.",
      );
      return;
    }
    const requestId =
      retailKey.current?.requestId ??
      `retail-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    retailKey.current = { fingerprint, requestId };
    try {
      const receipt = await api.request<{ ticket: Ticket }>(
        retailPath,
        "POST",
        {
          products,
          currency,
          requestId,
          ...(customerId ? { businessCustomerId: customerId } : {}),
        },
      );
      if (
        receipt.ticket.businessId !== businessId ||
        receipt.ticket.appointmentId !== null ||
        receipt.ticket.retailRequestId !== requestId ||
        (receipt.ticket.businessCustomerId ?? undefined) !== customerId ||
        receipt.ticket.currency !== currency
      )
        throw new Error("Retail ticket scope mismatch");
      retailKey.current = null;
      setTicket(receipt.ticket);
      setProductDrafts({});
      setSaleCustomer(null);
    } catch (error) {
      if (
        error instanceof ApiError &&
        [400, 403, 404, 409].includes(error.status)
      )
        retailKey.current = null;
      throw error;
    }
  }

  function openLineReturn(line: Ticket["lines"][number] | null) {
    setReturnLine(line);
    setReturnQuantity("");
    setReturnReason("");
    setRestock(false);
    setReturnAmounts({});
    setReturnMessage("");
  }

  async function saveLineReturn() {
    if (!ticket || !returnLine) return;
    const quantity = Number(returnQuantity);
    const reason = returnReason.trim();
    const allocations: Array<{ originalEntryId: string; amountMinor: string }> =
      [];
    try {
      if (
        !Number.isSafeInteger(quantity) ||
        quantity < 1 ||
        quantity > returnLine.quantity - (returnLine.returnedQuantity ?? 0) ||
        !reason
      )
        throw new Error();
      for (const row of items ?? []) {
        if (!row.method || !returnAmounts[row.id]?.trim()) continue;
        const amountMinor = parseCashCount(
          returnAmounts[row.id]!,
          ticket.currency,
        );
        if (
          amountMinor === "0" ||
          BigInt(amountMinor) > BigInt(row.amountMinor)
        )
          throw new Error();
        allocations.push({ originalEntryId: row.id, amountMinor });
      }
      const returnedMinor =
        BigInt(returnLine.unitAmountMinor) * BigInt(quantity);
      const allocated = allocations.reduce(
        (sum, part) => sum + BigInt(part.amountMinor),
        0n,
      );
      const unpaid = BigInt(balance?.remainingMinor ?? "0");
      if (allocated > returnedMinor || returnedMinor - allocated > unpaid)
        throw new Error();
    } catch {
      setReturnMessage(
        "Adet, iade nedeni ve ödeme yöntemlerine ayrılan tutarları kontrol edin.",
      );
      return;
    }
    const position = returnLine.position;
    const payload = { quantity, reason, restock, allocations };
    const fingerprint = JSON.stringify([ticket.id, position, payload]);
    const requestId =
      lineReturnKeys.current.get(fingerprint) ??
      `line-return-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    lineReturnKeys.current.set(fingerprint, requestId);
    const receipt = await api.request<{
      businessId: string;
      ticketId: string;
      position: number;
      quantity: number;
      restocked: boolean;
    }>(
      `${financialPath}/tickets/${encodeURIComponent(ticket.id)}/lines/${position}/returns`,
      "POST",
      { ...payload, requestId },
    );
    if (
      receipt.businessId !== businessId ||
      receipt.ticketId !== ticket.id ||
      receipt.position !== position ||
      receipt.quantity !== quantity ||
      receipt.restocked !== restock
    )
      throw new Error("Ticket return scope mismatch");
    lineReturnKeys.current.delete(fingerprint);
    setTicket((current) =>
      current?.id === ticket.id
        ? {
            ...current,
            lines: current.lines.map((line) =>
              line.position === position
                ? {
                    ...line,
                    returnedQuantity: (line.returnedQuantity ?? 0) + quantity,
                  }
                : line,
            ),
          }
        : current,
    );
    openLineReturn(null);
    setReturnMessage("Kalem iadesi veya iptali kaydedildi.");
    await refresh();
  }

  function resetCollection() {
    setItems(null);
    setBalance(null);
    setMethod(null);
    setDraft("");
    setMessage("");
    setRefundTarget(null);
    setRefundMessage("");
    openLineReturn(null);
  }

  function selectRetailTicket(next: Ticket | null) {
    resetCollection();
    setTicket(next);
  }

  async function loadRetailTickets(after?: string) {
    const query = after ? `?after=${encodeURIComponent(after)}` : "";
    const result = await api.request<{
      items: Ticket[];
      nextCursor: string | null;
    }>(`${retailPath}${query}`);
    if (
      result.items.some(
        (item) => item.businessId !== businessId || item.appointmentId !== null,
      )
    )
      throw new Error("Retail ticket scope mismatch");
    setRecent((current) =>
      after
        ? [
            ...current,
            ...result.items.filter(
              (item) => !current.some((row) => row.id === item.id),
            ),
          ]
        : result.items,
    );
    setNextSale(result.nextCursor);
    const pendingRequest = retailKey.current?.requestId;
    const recovered =
      pendingRequest &&
      result.items.find((item) => item.retailRequestId === pendingRequest);
    if (recovered) {
      retailKey.current = null;
      setProductDrafts({});
      setSaleCustomer(null);
      selectRetailTicket(recovered);
    }
  }

  function matchesScope(row: {
    businessId?: string;
    appointmentId?: string;
    ticketId?: string;
  }) {
    return (
      row.businessId === businessId &&
      (retail
        ? row.ticketId === ticket?.id
        : row.appointmentId === appointmentId)
    );
  }

  function setScoped(rows: Receipt[]) {
    if (rows.some((row) => !matchesScope(row)))
      throw new Error("Appointment collection scope mismatch");
    setItems(rows);
  }
  async function refresh() {
    const value = await api.request<{
      items: Receipt[];
      businessId?: string;
      appointmentId?: string;
      ticketId?: string;
      currency?: string;
      remainingMinor?: string;
    }>(path);
    if (value.remainingMinor !== undefined) {
      if (
        !matchesScope(value) ||
        !value.currency ||
        !/^\d+$/.test(value.remainingMinor)
      )
        throw new Error("Appointment balance scope mismatch");
      setScoped(value.items);
      setBalance({
        currency: value.currency,
        remainingMinor: value.remainingMinor,
      });
    } else {
      setScoped(value.items);
      setBalance(null);
    }
  }
  return (
    <View style={{ gap: 10 }}>
      {retail && (
        <>
          <Text style={{ fontWeight: "600" }}>Randevusuz ürün satışı</Text>
          {button(
            "Yeni ürün satışı",
            async () => selectRetailTicket(null),
            true,
          )}
          {button(
            "Son ürün satışlarını göster",
            () => loadRetailTickets(),
            true,
          )}
          {recent.map((item) => (
            <View key={item.id}>
              {button(
                `Satışı aç · ${item.lines.map((line) => line.label).join(", ")} · ${item.id.slice(-6)}`,
                async () => selectRetailTicket(item),
                true,
              )}
            </View>
          ))}
          {nextSale &&
            button(
              "Daha eski satışlar",
              () => loadRetailTickets(nextSale),
              true,
            )}
        </>
      )}
      {!retail &&
        button(
          "Randevu adisyonunu göster",
          async () => {
            setTicket(undefined);
            await loadTicket("GET");
          },
          true,
        )}
      {ticket === null && (
        <View style={{ gap: 6 }}>
          {retail && (
            <>
              {saleCustomer ? (
                <>
                  <Text>Müşteri · {saleCustomerLabel(saleCustomer)}</Text>
                  {button(
                    "Müşteri seçimini kaldır",
                    async () => setSaleCustomer(null),
                    true,
                  )}
                </>
              ) : (
                <>
                  {input(
                    "Müşteri ara (isteğe bağlı)",
                    customerSearch,
                    (value) => {
                      setCustomerSearch(value);
                      setSearchedCustomer(false);
                      setCustomerOptions([]);
                    },
                  )}
                  {button(
                    "Satış için müşteri ara",
                    async () => {
                      const search = customerSearch.trim();
                      if (!search) return;
                      const page = await listBusinessCustomers(
                        api,
                        businessId,
                        search,
                        1,
                      );
                      setSearchedCustomer(true);
                      setCustomerOptions(page.items);
                    },
                    true,
                  )}
                  {searchedCustomer && !customerOptions.length && (
                    <Text>Müşteri bulunamadı.</Text>
                  )}
                  {customerOptions.map((customer) => (
                    <View key={customer.id}>
                      {button(
                        saleCustomerLabel(customer),
                        async () => {
                          setSaleCustomer(customer);
                          setCustomerOptions([]);
                          setCustomerSearch("");
                          setSearchedCustomer(false);
                        },
                        true,
                      )}
                    </View>
                  ))}
                </>
              )}
            </>
          )}
          {button("Adisyon için ürünleri göster", () => loadProducts(), true)}
          {catalog.map((product) => (
            <View key={product.id}>
              {input(
                `${product.name} · ${product.price} ${product.currency} · adet`,
                productDrafts[product.id] ?? "",
                (quantity) =>
                  setProductDrafts((current) => ({
                    ...current,
                    [product.id]: quantity.slice(0, 4),
                  })),
              )}
            </View>
          ))}
          {nextProduct &&
            button("Daha fazla ürün", () => loadProducts(nextProduct), true)}
          {retail && catalog.length > 0 && (
            <Text>Adisyon oluşturulduğunda ürünler stoktan düşer.</Text>
          )}
          {Object.values(productDrafts).some(Boolean)
            ? button(
                retail ? "Ürün satışını kaydet" : "Ürünlerle adisyon oluştur",
                saveMixedTicket,
                true,
              )
            : !retail &&
              button(
                "Hizmet adisyonunu oluştur",
                () => loadTicket("POST"),
                true,
              )}
          {!!message && <Text accessibilityRole="alert">{message}</Text>}
        </View>
      )}
      {ticket && (
        <View style={{ gap: 6 }}>
          <Text style={{ fontWeight: "600" }}>
            {retail
              ? "Ürün satış adisyonu"
              : ticket.lines.some((line) => line.kind === "PRODUCT")
                ? "Hizmet ve ürün adisyonu"
                : "Hizmet adisyonu"}
          </Text>
          {ticket.lines.map((line) => (
            <View key={line.position}>
              <Text>
                {line.quantity} × {line.label} ·{" "}
                {formatMinorUnits(line.unitAmountMinor, ticket.currency)}
              </Text>
              {!!line.returnedQuantity && (
                <Text>İade edilen adet · {line.returnedQuantity}</Text>
              )}
              {(items?.some((row) => row.method) ||
                (balance && balance.remainingMinor !== "0")) &&
                line.quantity > (line.returnedQuantity ?? 0) &&
                line.unitAmountMinor !== "0" &&
                button(
                  `${line.label} iadesini aç`,
                  async () => openLineReturn(line),
                  true,
                )}
            </View>
          ))}
        </View>
      )}
      {(!retail || ticket) && (
        <Text style={{ fontWeight: "600" }}>
          {retail ? "Satış tahsilatı" : "Randevu tahsilatı"}
        </Text>
      )}
      {(!retail || ticket) &&
        button(
          "Tahsilat kaydını göster",
          async () => {
            setItems(null);
            setMethod(null);
            setBalance(null);
            setMessage("");
            setRefundTarget(null);
            setRefundMessage("");
            await refresh();
          },
          true,
        )}
      {items?.map((row) => (
        <View key={row.id}>
          <Text>
            {row.method ? methods[row.method] : "Tahsilat"} ·{" "}
            {formatMinorUnits(row.amountMinor, row.currency)}
          </Text>
          {!retail &&
            !ticket?.lines.some((line) => line.kind === "PRODUCT") &&
            row.method === "CASH" &&
            button(
              "Nakit iade kaydını aç",
              async () => {
                setRefundTarget(row);
                setRefundDraft("");
                setRefundMessage("");
              },
              true,
            )}
        </View>
      ))}
      {returnLine && ticket && (
        <View style={{ gap: 6 }}>
          <Text>
            {returnLine.label} · İade edilebilir adet{" "}
            {returnLine.quantity - (returnLine.returnedQuantity ?? 0)}
          </Text>
          {input("İade adedi", returnQuantity, setReturnQuantity)}
          {input("İade nedeni", returnReason, setReturnReason)}
          {returnLine.kind === "PRODUCT" &&
            button(
              restock
                ? "Satılabilir ürün stoğa eklenecek"
                : "Satılabilir ürünü stoğa ekle",
              async () => setRestock((value) => !value),
              !restock,
            )}
          <Text>
            Ödenen kısmın yapılmış iadesini ilgili tahsilata ayırın. Ödenmemiş
            kısım borçtan düşer.
          </Text>
          {items
            ?.filter((row) => row.method)
            .map((row) => (
              <View key={row.id}>
                {input(
                  `${methods[row.method!]} iadesi · ${formatMinorUnits(row.amountMinor, row.currency)} · ${row.id.slice(-6)}`,
                  returnAmounts[row.id] ?? "",
                  (value) =>
                    setReturnAmounts((current) => ({
                      ...current,
                      [row.id]: value,
                    })),
                )}
              </View>
            ))}
          {button("Kalem iadesini veya iptalini kaydet", saveLineReturn)}
          {button(
            "Kalem iadesini kapat",
            async () => openLineReturn(null),
            true,
          )}
        </View>
      )}
      {!!returnMessage && (
        <Text accessibilityRole="alert">{returnMessage}</Text>
      )}
      {refundTarget && (
        <>
          {input(
            `Elden iade tutarı (${refundTarget.currency})`,
            refundDraft,
            setRefundDraft,
          )}
          {button(
            "Yapılmış nakit iadeyi kaydet",
            async () => {
              let amountMinor: string;
              try {
                amountMinor = parseCashCount(
                  refundDraft,
                  refundTarget.currency,
                );
                if (
                  amountMinor === "0" ||
                  BigInt(amountMinor) > BigInt(refundTarget.amountMinor)
                )
                  throw new Error();
              } catch {
                setRefundMessage("Geçerli bir iade tutarı girin.");
                return;
              }
              const fingerprint = `${refundTarget.id}:${amountMinor}`;
              const idempotencyKey =
                refundKeys.current.get(fingerprint) ??
                `cash-refund-${Date.now()}-${Math.random().toString(36).slice(2)}`;
              refundKeys.current.set(fingerprint, idempotencyKey);
              const receipt = await api.request<{
                businessId: string;
                originalEntryId: string;
                amountMinor: string;
                currency: string;
              }>(
                `/businesses/${encodeURIComponent(businessId)}/financial/refunds`,
                "POST",
                {
                  originalEntryId: refundTarget.id,
                  amountMinor,
                  idempotencyKey,
                  reason: "MANUAL_CASH_REFUND",
                },
              );
              if (
                receipt.businessId !== businessId ||
                receipt.originalEntryId !== refundTarget.id ||
                receipt.amountMinor !== amountMinor ||
                receipt.currency !== refundTarget.currency
              )
                throw new Error("Cash refund receipt scope mismatch");
              refundKeys.current.delete(fingerprint);
              setRefundTarget(null);
              setRefundDraft("");
              setRefundMessage("Nakit iade kaydı oluşturuldu.");
            },
            true,
          )}
          {button(
            "İade kaydını kapat",
            async () => {
              setRefundTarget(null);
              setRefundDraft("");
              setRefundMessage("");
            },
            true,
          )}
        </>
      )}
      {!!refundMessage && (
        <Text accessibilityRole="alert">{refundMessage}</Text>
      )}
      {balance && (
        <Text>
          Kalan tahsilat ·{" "}
          {formatMinorUnits(balance.remainingMinor, balance.currency)}
        </Text>
      )}
      {(balance
        ? balance.remainingMinor !== "0" && items !== null
        : items?.length === 0) && (
        <>
          <Text>Alınmış ödemeyi seçtiğiniz yöntemle kaydedin.</Text>
          {balance &&
            input(`Alınan tutar (${balance.currency})`, draft, (value) =>
              setDraft(value.slice(0, 24)),
            )}
          {!!message && <Text accessibilityRole="alert">{message}</Text>}
          <View style={{ gap: 8 }}>
            {(Object.keys(methods) as Method[]).map((value) => (
              <View key={value}>
                {button(
                  methods[value],
                  async () => setMethod(value),
                  method !== value,
                )}
              </View>
            ))}
          </View>
          {method &&
            button(`${methods[method]} tahsilatını kaydet`, async () => {
              setMessage("");
              let payload: {
                method: Method;
                amountMinor?: string;
                requestId?: string;
              } = { method };
              let fingerprint: string | undefined;
              if (balance) {
                let amountMinor: string;
                try {
                  amountMinor = parseCashCount(draft, balance.currency);
                  if (
                    amountMinor === "0" ||
                    BigInt(amountMinor) > BigInt(balance.remainingMinor)
                  )
                    throw new Error();
                } catch {
                  setMessage(
                    "Kalan tutarı aşmayan pozitif bir tahsilat girin.",
                  );
                  return;
                }
                fingerprint = `${path}:${method}:${amountMinor}`;
                const requestId =
                  requestKeys.current.get(fingerprint) ??
                  `collection-${Date.now()}-${Math.random().toString(36).slice(2)}`;
                requestKeys.current.set(fingerprint, requestId);
                payload = { method, amountMinor, requestId };
              }
              const row = await api.request<Receipt>(path, "POST", payload);
              if (row.method !== method)
                throw new Error("Unexpected appointment collection method");
              if (
                !matchesScope(row) ||
                (payload.amountMinor &&
                  row.amountMinor !== payload.amountMinor) ||
                (balance && row.currency !== balance.currency)
              )
                throw new Error("Appointment collection scope mismatch");
              if (fingerprint) requestKeys.current.delete(fingerprint);
              setDraft("");
              setMethod(null);
              if (balance) {
                setItems(null);
                setBalance(null);
                await refresh();
              } else {
                setScoped([row]);
              }
            })}
        </>
      )}
    </View>
  );
}
