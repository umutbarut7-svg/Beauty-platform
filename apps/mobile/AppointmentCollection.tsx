import { useRef, useState, type ReactNode } from "react";
import { View } from "react-native";
import type {
  CatalogProduct,
  MvpApiClient,
  ProductPage,
} from "@beauty-platform/types";
import { parseCashCount } from "./BusinessCashShift";
import { AppText as Text, formatMinorUnits } from "./ui";

const methods = { CASH: "Nakit", POS: "POS", BANK_TRANSFER: "Havale" } as const;
type Method = keyof typeof methods;
type Ticket = {
  id: string;
  businessId: string;
  appointmentId: string;
  currency: string;
  lines: Array<{
    position: number;
    kind: string;
    label: string;
    quantity: number;
    unitAmountMinor: string;
  }>;
};
type Receipt = {
  id: string;
  businessId: string;
  appointmentId: string;
  amountMinor: string;
  currency: string;
  method: Method | null;
};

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
  appointmentId: string;
  button: (
    label: string,
    action: () => Promise<void>,
    secondary?: boolean,
  ) => ReactNode;
}) {
  const [ticket, setTicket] = useState<Ticket | null | undefined>(undefined);
  const [items, setItems] = useState<Receipt[] | null>(null);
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
  const path = `/businesses/${encodeURIComponent(businessId)}/financial/appointments/${encodeURIComponent(appointmentId)}/collection`;
  const ticketPath = `/businesses/${encodeURIComponent(businessId)}/financial/appointments/${encodeURIComponent(appointmentId)}/ticket`;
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
    await loadTicket(
      "POST",
      selected.map(([productId, quantity]) => ({
        productId,
        quantity: Number(quantity),
      })),
    );
    await refresh();
  }
  function setScoped(rows: Receipt[]) {
    if (
      rows.some(
        (row) =>
          row.businessId !== businessId || row.appointmentId !== appointmentId,
      )
    )
      throw new Error("Appointment collection scope mismatch");
    setItems(rows);
  }
  async function refresh() {
    const value = await api.request<{
      items: Receipt[];
      businessId?: string;
      appointmentId?: string;
      currency?: string;
      remainingMinor?: string;
    }>(path);
    if (value.remainingMinor !== undefined) {
      if (
        value.businessId !== businessId ||
        value.appointmentId !== appointmentId ||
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
      {button(
        "Randevu adisyonunu göster",
        async () => {
          setTicket(undefined);
          await loadTicket("GET");
        },
        true,
      )}
      {ticket === null && (
        <View style={{ gap: 6 }}>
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
          {Object.values(productDrafts).some(Boolean)
            ? button("Ürünlerle adisyon oluştur", saveMixedTicket, true)
            : button(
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
            {ticket.lines.some((line) => line.kind === "PRODUCT")
              ? "Hizmet ve ürün adisyonu"
              : "Hizmet adisyonu"}
          </Text>
          {ticket.lines.map((line) => (
            <Text key={line.position}>
              {line.quantity} × {line.label} ·{" "}
              {formatMinorUnits(line.unitAmountMinor, ticket.currency)}
            </Text>
          ))}
        </View>
      )}
      <Text style={{ fontWeight: "600" }}>Randevu tahsilatı</Text>
      {button(
        "Tahsilat kaydını göster",
        async () => {
          setItems(null);
          setMethod(null);
          setBalance(null);
          setMessage("");
          await refresh();
        },
        true,
      )}
      {items?.map((row) => (
        <Text key={row.id}>
          {row.method ? methods[row.method] : "Tahsilat"} ·{" "}
          {formatMinorUnits(row.amountMinor, row.currency)}
        </Text>
      ))}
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
                fingerprint = `${method}:${amountMinor}`;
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
                row.businessId !== businessId ||
                row.appointmentId !== appointmentId ||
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
