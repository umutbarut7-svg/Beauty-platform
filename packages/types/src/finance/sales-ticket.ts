import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId, minor, tryMinor } from "./financial-cash.js";
import {
  validProductVariantKey,
  validProductVariantLabel,
  type RequestedProduct,
} from "../booking-basket.js";

// A request is advisory. Always start from a live, scoped sale quote and
// replace the draft count, never increment it on a repeated tap.
export function requestedDelivery(
  line: RequestedProduct,
  products: readonly ProductQuote[],
) {
  const product = products.find((p) => p.productId === line.productId);
  if (!product)
    return {
      notice: "Güncel satış ürününü yükleyin ve stok durumunu kontrol edin.",
    };
  if (
    (line.expectedVariant !== undefined &&
      product.variantKey !== line.expectedVariant) ||
    line.currency !== "TRY" ||
    product.label !== line.name ||
    tryMinor(line.price) !== product.unitAmountMinor
  )
    return {
      notice:
        "Ad, varyant veya fiyat değişti. Müşteriyle teyit edip güncel ürünü seçin.",
    };
  try {
    const confirmed = selectProduct(product, String(line.quantity));
    return { quantity: String(confirmed.quantity) };
  } catch {
    return {
      notice: "İstenen miktar stokta yok. Teslim edilen adedi elle girin.",
    };
  }
}
export type ProductQuote = {
  productId: string;
  label: string;
  unitAmountMinor: string;
  revision: number;
  stock: bigint;
  variantKey?: string;
  variantLabel?: string;
};
export type ProductSelection = {
  productId: string;
  quantity: number;
  expectedRevision: number;
  expectedUnitAmountMinor: string;
};
export function discountedUnit(value: string, percent?: number) {
  if (percent === undefined) return value;
  if (!Number.isInteger(percent) || percent < 1 || percent > 99)
    throw new Error("İndirim %1–99 aralığında olmalı.");
  const price = BigInt(value);
  return (price - (price * BigInt(percent) + 50n) / 100n).toString();
}
export function ticketDiscount(input: string) {
  if (!input.trim()) return {};
  if (!/^[1-9][0-9]?$/.test(input.trim()))
    throw new Error("İndirim %1–99 aralığında olmalı.");
  return { discountPercent: Number(input.trim()) };
}
export function parseDiscount(row: Record<string, unknown>) {
  if (row.discountPercent === undefined && row.discountMinor === undefined)
    return {};
  if (
    typeof row.discountPercent !== "number" ||
    !Number.isInteger(row.discountPercent) ||
    row.discountPercent < 1 ||
    row.discountPercent > 99 ||
    typeof row.discountMinor !== "string" ||
    !/^[1-9]\d{0,17}$/.test(row.discountMinor)
  )
    throw new Error("Adisyon indirimi doğrulanamadı.");
  return {
    discountPercent: row.discountPercent,
    discountMinor: row.discountMinor,
  };
}
export type TicketDraft = {
  discountPercent?: number;
  products: ProductSelection[];
  requestId: string;
  businessCustomerId?: string;
};
function saleProductQuote(p: Record<string, unknown>): ProductQuote | null {
  if (!resourceId(p.id)) throw new Error("Invalid product scope");
  if (p.isActive !== true || p.unit !== "UNIT" || p.currency !== "TRY")
    return null;
  if (
    typeof p.name !== "string" ||
    !p.name.trim() ||
    p.name.length > 500 ||
    typeof p.revision !== "number" ||
    !Number.isInteger(p.revision) ||
    p.revision < 0 ||
    p.revision > 2147483647 ||
    typeof p.stockQuantity !== "string" ||
    !/^\d{1,12}(?:\.0{1,3})?$/.test(p.stockQuantity) ||
    typeof p.price !== "string"
  )
    throw new Error("Invalid product quote");
  const stock = BigInt(p.stockQuantity.split(".")[0]!);
  if (stock === 0n) return null;
  const amount = tryMinor(p.price);
  if (amount === "0") return null;
  if (
    (p.variantKey !== undefined || p.variantLabel !== undefined) &&
    (!validProductVariantKey(p.variantKey) ||
      !validProductVariantLabel(p.variantLabel))
  )
    throw new Error("Invalid product variant quote");
  return {
    productId: p.id,
    label: p.name,
    unitAmountMinor: amount,
    revision: p.revision,
    stock,
    ...(typeof p.variantKey === "string" && typeof p.variantLabel === "string"
      ? { variantKey: p.variantKey, variantLabel: p.variantLabel }
      : {}),
  };
}

// The same authorized, no-store exact SKU lookup as inventory. The sale
// projection intentionally excludes cost, private stock metadata and all
// non-saleable units, and uses the identical revision/price checks as paging.
export async function readSaleProductBySku(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  input: string,
) {
  const sku = input.trim();
  if (!resourceId(businessId) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(sku))
    throw new Error("Geçerli barkod veya ürün kodu girin.");
  const result = object(
    await api.request<unknown>(
      "/businesses/" +
        businessId +
        "/products/lookup?" +
        new URLSearchParams({ sku }),
    ),
  );
  if (result.businessId !== businessId || result.sku !== sku)
    throw new Error("Invalid product scope");
  if (result.product === null) return { status: "NOT_FOUND" as const };
  const p = object(result.product);
  if (!resourceId(p.id) || p.businessId !== businessId || p.sku !== sku)
    throw new Error("Invalid product scope");
  const quote = saleProductQuote(p);
  return quote
    ? { status: "AVAILABLE" as const, quote }
    : { status: "UNAVAILABLE" as const, productId: p.id };
}

// A repeated scan does not silently multiply a sale. A changed quote clears
// only that item's count so staff must explicitly review the new price/stock.
export function mergeSaleBarcodeQuote(
  products: readonly ProductQuote[],
  counts: Record<string, string>,
  quote: ProductQuote,
) {
  const before = products.find((p) => p.productId === quote.productId);
  const changed =
    !!before &&
    (before.revision !== quote.revision ||
      before.unitAmountMinor !== quote.unitAmountMinor ||
      before.label !== quote.label ||
      before.variantKey !== quote.variantKey ||
      before.variantLabel !== quote.variantLabel ||
      before.stock !== quote.stock);
  let count = changed ? "" : counts[quote.productId]?.trim() || "1";
  let review = changed;
  if (count) {
    try {
      selectProduct(quote, count);
    } catch {
      count = "";
      review = true;
    }
  }
  return {
    products: before
      ? products.map((p) => (p.productId === quote.productId ? quote : p))
      : [quote, ...products],
    counts: { ...counts, [quote.productId]: count },
    review,
  };
}

export async function readSaleProducts(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  after?: string,
) {
  if (!resourceId(businessId) || (after !== undefined && !resourceId(after)))
    throw new Error("Invalid product scope");
  const r = object(
    await api.request<unknown>(
      "/businesses/" +
        businessId +
        "/products" +
        (after ? "?after=" + after : ""),
    ),
  );
  if (
    !Array.isArray(r.items) ||
    r.items.length > 50 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Invalid product page");
  const ids = new Set<string>(),
    products: ProductQuote[] = [];
  for (const value of r.items) {
    const p = object(value);
    if (
      !resourceId(p.id) ||
      p.businessId !== businessId ||
      ids.has(p.id) ||
      (after && p.id <= after)
    )
      throw new Error("Invalid product scope");
    ids.add(p.id);
    const quote = saleProductQuote(p);
    if (quote) products.push(quote);
  }
  if (
    r.nextCursor !== null &&
    (r.items.length !== 50 ||
      object(r.items.at(-1)).id !== r.nextCursor ||
      r.nextCursor === after)
  )
    throw new Error("Invalid product cursor");
  return { products, nextCursor: r.nextCursor };
}
export function selectProduct(
  quote: ProductQuote,
  count: string,
): ProductSelection {
  if (
    !/^[1-9]\d{0,3}$/.test(count) ||
    Number(count) > 1000 ||
    BigInt(count) > quote.stock
  )
    throw new Error("Adet ve stok miktarını kontrol edin.");
  return {
    productId: quote.productId,
    quantity: Number(count),
    expectedRevision: quote.revision,
    expectedUnitAmountMinor: quote.unitAmountMinor,
  };
}
export function validateSelections(
  products: ProductSelection[],
  retail: boolean,
) {
  if (
    products.length > 20 ||
    (retail && !products.length) ||
    new Set(products.map((p) => p.productId)).size !== products.length ||
    products.some(
      (p) =>
        !resourceId(p.productId) ||
        !Number.isInteger(p.quantity) ||
        p.quantity < 1 ||
        p.quantity > 1000 ||
        !Number.isInteger(p.expectedRevision) ||
        p.expectedRevision < 0 ||
        p.expectedRevision > 2147483647 ||
        !/^[1-9]\d{0,17}$/.test(p.expectedUnitAmountMinor),
    )
  )
    throw new Error("Invalid product selection");
}
export type SaleTicket = {
  discountPercent?: number;
  discountMinor?: string;
  id: string;
  currency: "TRY";
  lines: {
    position: number;
    kind: "SERVICE" | "PRODUCT";
    referenceId: string;
    label: string;
    quantity: number;
    returnedQuantity: number;
    unitAmountMinor: string;
  }[];
};
export function parseSaleTicket(
  value: unknown,
  businessId: string,
  appointmentId: string | null,
): SaleTicket {
  const r = object(value);
  if (
    !resourceId(r.id) ||
    r.businessId !== businessId ||
    r.appointmentId !== appointmentId ||
    r.currency !== "TRY" ||
    !Array.isArray(r.lines) ||
    !r.lines.length ||
    r.lines.length > (appointmentId ? 24 : 20)
  )
    throw new Error("Invalid sale ticket");
  const lines = r.lines.map((raw: unknown, index: number) => {
    const l = object(raw),
      kind = l.kind;
    if (
      l.position !== index + 1 ||
      (kind !== "SERVICE" && kind !== "PRODUCT") ||
      !resourceId(l.referenceId) ||
      typeof l.label !== "string" ||
      !l.label.trim() ||
      l.label.length > 500 ||
      typeof l.quantity !== "number" ||
      !Number.isInteger(l.quantity) ||
      l.quantity < 1 ||
      l.quantity > 1000 ||
      typeof l.returnedQuantity !== "number" ||
      !Number.isInteger(l.returnedQuantity) ||
      l.returnedQuantity < 0 ||
      l.returnedQuantity > l.quantity
    )
      throw new Error("Invalid ticket line");
    return {
      position: index + 1,
      kind: kind as "SERVICE" | "PRODUCT",
      referenceId: l.referenceId,
      label: l.label,
      quantity: l.quantity,
      returnedQuantity: l.returnedQuantity,
      unitAmountMinor: minor(l.unitAmountMinor),
    };
  });
  const products = lines.filter((l) => l.kind === "PRODUCT");
  const services = lines.filter((l) => l.kind === "SERVICE");
  if (
    !validTicketOrder(lines, !appointmentId) ||
    new Set(services.map((l) => l.referenceId)).size !== services.length
  )
    throw new Error("Invalid ticket services");
  if (new Set(products.map((l) => l.referenceId)).size !== products.length)
    throw new Error("Duplicate ticket product");
  return { id: r.id, currency: "TRY", lines, ...parseDiscount(r) };
}
export function validTicketOrder(
  lines: readonly { kind: string; quantity: number }[],
  retail: boolean,
) {
  const count = lines.filter((l) => l.kind === "SERVICE").length;
  return (
    (retail ? count === 0 : count >= 1 && count <= 4) &&
    lines.length - count <= 20 &&
    lines.every((l, i) =>
      i < count
        ? l.kind === "SERVICE" &&
          Number.isInteger(l.quantity) &&
          l.quantity >= 1 &&
          l.quantity <= 999
        : l.kind === "PRODUCT",
    )
  );
}
export async function createSaleTicket(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  appointmentId: string | null,
  draft: TicketDraft,
) {
  if (
    !resourceId(businessId) ||
    (appointmentId !== null && !resourceId(appointmentId)) ||
    !resourceId(draft.requestId)
  )
    throw new Error("Invalid ticket scope");
  if (
    draft.businessCustomerId !== undefined &&
    (appointmentId !== null || !resourceId(draft.businessCustomerId))
  )
    throw new Error("Invalid retail customer scope");
  validateSelections(draft.products, appointmentId === null);
  const base = "/businesses/" + businessId + "/financial/";
  const wrapper = object(
    await api.request<unknown>(
      base +
        (appointmentId
          ? "appointments/" + appointmentId + "/ticket"
          : "retail-tickets"),
      "POST",
      appointmentId
        ? {
            products: draft.products,
            ...(draft.discountPercent !== undefined
              ? { discountPercent: draft.discountPercent }
              : {}),
          }
        : {
            products: draft.products,
            ...(draft.discountPercent !== undefined
              ? { discountPercent: draft.discountPercent }
              : {}),
            currency: "TRY",
            requestId: draft.requestId,
            ...(draft.businessCustomerId
              ? { businessCustomerId: draft.businessCustomerId }
              : {}),
          },
    ),
  );
  const ticket = parseSaleTicket(wrapper.ticket, businessId, appointmentId);
  if (
    !appointmentId &&
    (object(wrapper.ticket).retailRequestId !== draft.requestId ||
      (object(wrapper.ticket).businessCustomerId ?? null) !==
        (draft.businessCustomerId ?? null))
  )
    throw new Error("Retail request or customer mismatch");
  const lines = ticket.lines.filter((l) => l.kind === "PRODUCT");
  if (
    ticket.discountPercent !== draft.discountPercent ||
    lines.length !== draft.products.length ||
    draft.products.some(
      (p) =>
        !lines.some(
          (l) =>
            l.referenceId === p.productId &&
            l.quantity === p.quantity &&
            l.unitAmountMinor ===
              discountedUnit(p.expectedUnitAmountMinor, draft.discountPercent),
        ),
    )
  )
    throw new Error("Ticket quote mismatch");
  return ticket;
}

export async function readRetailTickets(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  after?: string,
) {
  if (!resourceId(businessId) || (after !== undefined && !resourceId(after)))
    throw new Error("Invalid retail history scope");
  const r = object(
    await api.request<unknown>(
      "/businesses/" +
        businessId +
        "/financial/retail-tickets" +
        (after ? "?after=" + after : ""),
    ),
  );
  if (
    !Array.isArray(r.items) ||
    r.items.length > 30 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Invalid retail history");
  const seen = new Set<string>();
  const items = r.items.map((v: unknown) => {
    const row = object(v);
    if (
      !resourceId(row.id) ||
      row.businessId !== businessId ||
      row.appointmentId !== null ||
      row.id === after ||
      seen.has(row.id) ||
      typeof row.createdAt !== "string" ||
      !Number.isFinite(Date.parse(row.createdAt))
    )
      throw new Error("Invalid retail ticket scope");
    seen.add(row.id);
    // Manual creation is TRY-only; preserve other currencies without claiming their scale.
    return {
      id: row.id,
      createdAt: row.createdAt,
      ticket:
        row.currency === "TRY" ? parseSaleTicket(row, businessId, null) : null,
    };
  });
  if (
    r.nextCursor !== null &&
    (items.length !== 30 || items.at(-1)?.id !== r.nextCursor)
  )
    throw new Error("Invalid retail cursor");
  return { items, nextCursor: r.nextCursor };
}

export type SaleCustomer = { id: string; label: string };
function parseSaleCustomer(value: unknown, businessId: string): SaleCustomer {
  const c = object(value);
  if (!resourceId(c.id) || c.businessId !== businessId || c.archivedAt != null)
    throw new Error("Invalid retail customer");
  const text = (v: unknown) =>
    typeof v === "string" ? v.trim().slice(0, 254) : "";
  const name = [text(c.firstName), text(c.lastName)].filter(Boolean).join(" ");
  const contact =
    text(c.phone) ||
    text(c.email) ||
    text(c.accountEmail) ||
    text(c.alternateEmail);
  return {
    id: c.id,
    label:
      [name, contact].filter(Boolean).join(" · ") ||
      "Müşteri profili · " + c.id,
  };
}

// A CRM handoff never falls back to anonymous sales or a similarly named customer.
export async function readSaleCustomer(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
): Promise<SaleCustomer> {
  if (!resourceId(businessId) || !resourceId(customerId))
    throw new Error("Invalid retail customer scope");
  const detail = object(
    await api.request<unknown>(
      "/businesses/" + businessId + "/customers/" + customerId,
    ),
  );
  const customer = parseSaleCustomer(detail.customer, businessId);
  if (customer.id !== customerId || object(detail.customer).archivedAt !== null)
    throw new Error("Invalid retail customer");
  return customer;
}

export async function searchSaleCustomers(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  search: string,
  page = 1,
) {
  const query = search.trim();
  if (
    !resourceId(businessId) ||
    query.length < 2 ||
    query.length > 100 ||
    !Number.isSafeInteger(page) ||
    page < 1
  )
    throw new Error("En az iki karakter girin.");
  const params = new URLSearchParams({
    search: query,
    page: String(page),
    limit: "25",
  });
  const r = object(
    await api.request<unknown>(
      "/businesses/" + businessId + "/customers?" + params,
    ),
  );
  if (
    r.page !== page ||
    typeof r.pages !== "number" ||
    !Number.isSafeInteger(r.pages) ||
    r.pages < 0 ||
    !Array.isArray(r.items) ||
    r.items.length > 25
  )
    throw new Error("Invalid customer page");
  const ids = new Set<string>();
  const items = r.items.map((value: unknown): SaleCustomer => {
    const customer = parseSaleCustomer(value, businessId);
    if (ids.has(customer.id)) throw new Error("Invalid retail customer");
    ids.add(customer.id);
    return customer;
  });
  return { items, nextPage: page < r.pages ? page + 1 : null };
}

// Read-only previews use the same unit rounding and limits as confirmation.
export function changeQuantity(quote: ProductQuote, raw: string, step: 1 | -1) {
  const value = raw.trim();
  if (value && !/^[1-9]\d{0,3}$/.test(value)) return raw;
  const next = Number(value) + step;
  if (next < 0 || next > 1000 || BigInt(next) > quote.stock) return raw;
  return next === 0 ? "" : String(next);
}
export function productSubtotal(
  quotes: readonly ProductQuote[],
  counts: Readonly<Record<string, string>>,
  discount: string,
) {
  try {
    const products = quotes
      .filter((p) => counts[p.productId]?.trim())
      .map((p) => selectProduct(p, counts[p.productId]!.trim()));
    if (!products.length) return null;
    validateSelections(products, false);
    const percent = ticketDiscount(discount).discountPercent;
    let units = 0,
      subtotal = 0n;
    for (const line of products) {
      const unit = BigInt(
        discountedUnit(line.expectedUnitAmountMinor, percent),
      );
      if (unit <= 0n) return null;
      subtotal += unit * BigInt(line.quantity);
      units += line.quantity;
    }
    return { units, amountMinor: String(subtotal) };
  } catch {
    return null;
  }
}
