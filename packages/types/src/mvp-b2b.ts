import { object, resourceId } from "./finance/financial-cash.js";
import type { MvpApiClient } from "./mvp-client.js";
import type { InventoryUnit } from "./mvp-inventory.js";
import { normalizeProductVariant } from "./product-variant.js";
import { validColorCode } from "./appointment-materials.js";
export type SupplierKind =
  "BRAND" | "MANUFACTURER" | "DISTRIBUTOR" | "WHOLESALER";
export interface SupplierProfile {
  businessId: string;
  kind: SupplierKind;
  description: string;
  isListed: boolean;
  revision: number;
}
export interface B2BSupplier {
  id: string;
  name: string;
  isVerified: boolean;
  supplierProfile: { kind: SupplierKind; description: string };
}
export type B2BVariantSnapshot = {
  brand: string | null;
  colorCode: string | null;
  modelName: string | null;
  seriesName: string | null;
  lengthCm: string | null;
  packageNetQuantity: string | null;
};
const variantFields = [
  "brand",
  "colorCode",
  "modelName",
  "seriesName",
  "lengthCm",
  "packageNetQuantity",
] as const;

// Only explicit catalogue metadata is captured. No inference from a name, SKU,
// or historic quote; null means a field was not specified by the supplier.
export function b2bVariantSnapshot(raw: unknown): B2BVariantSnapshot {
  const value = object(raw);
  const brand = value.brand ?? null;
  const colorCode = value.colorCode ?? null;
  const rawPackage = value.packageNetQuantity ?? null;
  if (
    (brand !== null &&
      (typeof brand !== "string" ||
        brand.length > 120 ||
        /[\p{Cc}\p{Cf}]/u.test(brand))) ||
    (colorCode !== null && !validColorCode(colorCode)) ||
    (rawPackage !== null &&
      (typeof rawPackage !== "string" ||
        !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(rawPackage) ||
        purchaseQuantity(rawPackage) === 0n ||
        value.unit === "UNIT"))
  )
    throw new Error("B2B ürün varyantı doğrulanamadı.");
  const variant = normalizeProductVariant({
    modelName: value.modelName ?? undefined,
    seriesName: value.seriesName ?? undefined,
    lengthCm: value.lengthCm ?? undefined,
  });
  return {
    brand:
      typeof brand === "string" ? brand.normalize("NFC").trim() || null : null,
    colorCode,
    modelName: variant.modelName ?? null,
    seriesName: variant.seriesName ?? null,
    lengthCm: variant.lengthCm ?? null,
    packageNetQuantity:
      typeof rawPackage === "string"
        ? rawPackage.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "")
        : null,
  };
}
export function readB2BVariantSnapshot(
  raw: unknown,
): B2BVariantSnapshot | null {
  // Legacy quotes have no snapshot; never reconstruct a historic variant from
  // current mutable catalog data.
  if (raw == null) return null;
  const value = object(raw);
  if (
    Object.keys(value).length !== variantFields.length ||
    variantFields.some(
      (field) =>
        !(field in value) ||
        (value[field] !== null && typeof value[field] !== "string"),
    )
  )
    throw new Error("B2B teklif varyantı doğrulanamadı.");
  const snapshot = b2bVariantSnapshot(value);
  if (variantFields.some((field) => snapshot[field] !== value[field]))
    throw new Error("B2B teklif varyantı doğrulanamadı.");
  return snapshot;
}
export function b2bKnownVariantMatches(
  expected: B2BVariantSnapshot | null,
  candidate: B2BVariantSnapshot,
) {
  if (!expected) return true;
  return variantFields.every(
    (field) =>
      expected[field] === null ||
      expected[field]?.toLowerCase() === candidate[field]?.toLowerCase(),
  );
}
export function b2bVariantKey(
  product: Pick<B2BProduct, "sku" | "unit"> & Partial<B2BVariantSnapshot>,
) {
  return JSON.stringify([
    product.sku,
    product.unit,
    b2bVariantSnapshot(product),
  ]);
}
export function b2bVariantLabel(
  product: Pick<B2BProduct, "sku" | "unit"> & Partial<B2BVariantSnapshot>,
) {
  const v = b2bVariantSnapshot(product);
  return [
    v.brand,
    v.seriesName,
    v.modelName,
    v.lengthCm ? v.lengthCm + " cm" : null,
    v.colorCode,
    v.packageNetQuantity
      ? v.packageNetQuantity +
        (product.unit === "G" ? " g" : " ml") +
        " / paket"
      : null,
    product.sku,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function b2bQuoteVariantLabel(
  quote: Pick<B2BQuote, "sku" | "unit" | "variantSnapshot">,
) {
  const v = readB2BVariantSnapshot(quote.variantSnapshot);
  if (!v || !Object.values(v).some(Boolean))
    return quote.sku + " · Varyant bilgisi belirtilmemiş";
  return b2bVariantLabel({ ...v, sku: quote.sku, unit: quote.unit });
}
export function verifyB2BRequestedVariant(
  quote: B2BQuote,
  product: B2BProduct,
) {
  const snapshot = readB2BVariantSnapshot(quote.variantSnapshot);
  if (
    !snapshot ||
    b2bVariantKey({ ...snapshot, sku: quote.sku, unit: quote.unit }) !==
      b2bVariantKey(product)
  )
    throw new Error(
      "Teklif ürün varyantı değişti; güncel teklifi kontrol edin.",
    );
}

export interface B2BProduct extends Partial<B2BVariantSnapshot> {
  b2bThumbnail?: string | null;
  id: string;
  name: string;
  brand: string | null;
  sku: string;
  description: string | null;
  price: string;
  currency: string;
  unit: InventoryUnit;
}
export interface B2BQuote {
  id: string;
  buyerBusinessId: string;
  supplierBusinessId: string;
  productId: string;
  productName: string;
  sku: string;
  unit: InventoryUnit;
  variantSnapshot?: B2BVariantSnapshot | null;
  quantity: string;
  buyerNote: string;
  supplierNote: string | null;
  status: "REQUESTED" | "QUOTED" | "DECLINED" | "CANCELLED";
  quotedUnitPrice: string | null;
  stockProductId?: string | null;
  orderRecordedAt?: string | null;
  receivedQuantity?: string;
  currency: string | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  buyer: { name: string };
  supplier: { name: string };
}

export type B2BQuoteSide = "BUYER" | "SUPPLIER";

export type B2BCatalogSearch = {
  query: string;
  mode: "supplier" | "product";
  unit?: InventoryUnit;
};

/** Keep product and unit filters on every supplier and product page. A
 * supplier-name filter must never be applied to the supplier's products. */
export function b2bCatalogSearchParams(
  search: B2BCatalogSearch,
  scope: "suppliers" | "products",
  after?: string | null,
) {
  const params = new URLSearchParams();
  const query = search.query.trim();
  if (search.mode === "product" || search.unit) {
    if (query) params.set("productQuery", query);
    if (search.unit) params.set("productUnit", search.unit);
  } else if (scope === "suppliers" && query) {
    params.set("query", query);
  }
  if (after) params.set("after", after);
  return params;
}

export function b2bQuoteBelongsTo(
  quote: B2BQuote,
  businessId: string,
  side: B2BQuoteSide,
) {
  return (
    typeof quote?.id === "string" &&
    quote.id.length > 0 &&
    (side === "BUYER" ? quote.buyerBusinessId : quote.supplierBusinessId) ===
      businessId
  );
}

export function verifyB2BQuoteReceipt(
  quote: B2BQuote,
  businessId: string,
  side: B2BQuoteSide,
  expected:
    | Pick<B2BQuote, "supplierBusinessId" | "productId">
    | Pick<B2BQuote, "id" | "status" | "revision">,
) {
  if (
    !b2bQuoteBelongsTo(quote, businessId, side) ||
    typeof quote.productName !== "string" ||
    !Number.isSafeInteger(quote.revision) ||
    !["REQUESTED", "QUOTED", "DECLINED", "CANCELLED"].includes(quote.status) ||
    Object.entries(expected).some(
      ([key, value]) => quote[key as keyof B2BQuote] !== value,
    )
  )
    throw new Error("Teklif kayıt sonucu doğrulanamadı.");
  readB2BVariantSnapshot(quote.variantSnapshot);
  return quote;
}

type Api = Pick<MvpApiClient, "request">;
const quantityFormat = /^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/;
const scopedQuotePath = (businessId: string, quoteId: string) => {
  if (!resourceId(businessId) || !resourceId(quoteId))
    throw new Error("Invalid purchase scope");
  return `/businesses/${businessId}/b2b/quotes/${quoteId}`;
};

export function purchaseQuantity(value: string) {
  if (!quantityFormat.test(value))
    throw new Error("Teslimat miktarı doğrulanamadı.");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 1000n + BigInt(fraction.padEnd(3, "0"));
}

export async function findPurchaseStockProducts(
  api: Api,
  businessId: string,
  quote: B2BQuote,
  query: string,
) {
  const response = object(
    await api.request(
      scopedQuotePath(businessId, quote.id) +
        "/stock-products?" +
        new URLSearchParams({ query }),
    ),
  );
  if (
    response.businessId !== businessId ||
    response.quoteId !== quote.id ||
    !Array.isArray(response.items) ||
    response.items.length > 20
  )
    throw new Error("Teslimat ürünleri doğrulanamadı.");
  return response.items.map((value) => {
    const row = object(value);
    if (
      !resourceId(row.id) ||
      typeof row.name !== "string" ||
      typeof row.sku !== "string" ||
      row.unit !== quote.unit
    )
      throw new Error("Teslimat ürün kapsamı doğrulanamadı.");
    const variant = b2bVariantSnapshot(row);
    if (
      !b2bKnownVariantMatches(
        readB2BVariantSnapshot(quote.variantSnapshot),
        variant,
      )
    )
      throw new Error("Teslimat ürünü teklif varyantıyla uyuşmuyor.");
    return {
      id: row.id,
      name: row.name,
      sku: row.sku,
      unit: quote.unit,
      ...variant,
    };
  });
}

export async function recordAgreedPurchase(
  api: Api,
  businessId: string,
  quote: B2BQuote,
  stockProductId: string,
) {
  if (
    !b2bQuoteBelongsTo(quote, businessId, "BUYER") ||
    !resourceId(stockProductId)
  )
    throw new Error("Sipariş kaydı kapsamı doğrulanamadı.");
  const saved = await api.request<B2BQuote>(
    scopedQuotePath(businessId, quote.id) + "/purchase",
    "POST",
    {
      expectedRevision: quote.revision,
      stockProductId,
      alreadyAgreed: true,
    },
  );
  if (
    JSON.stringify(readB2BVariantSnapshot(saved.variantSnapshot)) !==
      JSON.stringify(readB2BVariantSnapshot(quote.variantSnapshot)) ||
    saved.stockProductId !== stockProductId ||
    saved.id !== quote.id ||
    saved.buyerBusinessId !== businessId ||
    saved.status !== "QUOTED" ||
    typeof saved.orderRecordedAt !== "string" ||
    !Number.isFinite(Date.parse(saved.orderRecordedAt)) ||
    typeof saved.receivedQuantity !== "string" ||
    purchaseQuantity(saved.receivedQuantity) > purchaseQuantity(quote.quantity)
  )
    throw new Error("Sipariş kaydı doğrulanamadı.");
  return saved;
}

export async function receivePurchase(
  api: Api,
  businessId: string,
  quote: B2BQuote,
  quantity: string,
  idempotencyKey: string,
) {
  const value = purchaseQuantity(quantity);
  const previous = purchaseQuantity(quote.receivedQuantity ?? "0");
  const ordered = purchaseQuantity(quote.quantity);
  if (
    !b2bQuoteBelongsTo(quote, businessId, "BUYER") ||
    !quote.orderRecordedAt ||
    !resourceId(quote.stockProductId) ||
    value <= 0n ||
    previous + value > ordered ||
    (quote.unit === "UNIT" && value % 1000n !== 0n)
  )
    throw new Error("Kalan sipariş miktarına uygun bir teslimat girin.");
  const r = object(
    await api.request(
      scopedQuotePath(businessId, quote.id) + "/receipts",
      "POST",
      {
        expectedRevision: quote.revision,
        quantity,
        idempotencyKey,
      },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.purchaseQuoteId !== quote.id ||
    r.productId !== quote.stockProductId ||
    r.revision !== quote.revision + 1 ||
    !resourceId(r.movementId) ||
    typeof r.receivedQuantity !== "string" ||
    purchaseQuantity(r.receivedQuantity) !== previous + value
  )
    throw new Error("Teslimat sonucu doğrulanamadı.");
  return {
    ...quote,
    receivedQuantity: r.receivedQuantity,
    revision: r.revision,
  };
}

/** Validate catalog results before replacing the displayed supplier or product list. */
export function validateCatalogPage<T extends B2BSupplier | B2BProduct>(
  page: { items: T[]; nextCursor: string | null },
  scope: T extends B2BSupplier ? "suppliers" : "products",
  after?: string | null,
) {
  const invalid = () =>
    new Error("Tedarik kataloğu doğrulanamadı. Lütfen tekrar deneyin.");
  if (
    !page ||
    !Array.isArray(page.items) ||
    page.items.length > 50 ||
    (page.nextCursor !== null &&
      (!resourceId(page.nextCursor) ||
        page.items.length !== 50 ||
        page.items.at(-1)?.id !== page.nextCursor))
  )
    throw invalid();
  const ids = new Set<string>();
  for (const item of page.items) {
    if (
      !resourceId(item?.id) ||
      ids.has(item.id) ||
      item.id === after ||
      typeof item.name !== "string" ||
      !item.name.trim()
    )
      throw invalid();
    ids.add(item.id);
    if (scope === "suppliers") {
      if (
        !("supplierProfile" in item) ||
        typeof item.isVerified !== "boolean" ||
        typeof item.supplierProfile?.description !== "string" ||
        !["BRAND", "MANUFACTURER", "DISTRIBUTOR", "WHOLESALER"].includes(
          item.supplierProfile.kind,
        )
      )
        throw invalid();
    } else if (
      !("sku" in item) ||
      typeof item.sku !== "string" ||
      !(item.brand === null || typeof item.brand === "string") ||
      !(item.description === null || typeof item.description === "string") ||
      typeof item.price !== "string" ||
      !/^\d{1,16}(?:\.\d{1,3})?$/.test(item.price) ||
      typeof item.currency !== "string" ||
      !/^[A-Z]{3}$/.test(item.currency) ||
      !["UNIT", "ML", "G"].includes(item.unit)
    )
      throw invalid();
    if (scope === "products") b2bVariantSnapshot(item);
  }
}

export function b2bPicture(data: unknown) {
  return typeof data === "string" &&
    data.length <= 16384 &&
    data.length % 4 === 0 &&
    /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(data)
    ? "data:image/jpeg;base64," + data
    : undefined;
}

// List-price preview only. Do not send this value in a quote or use it for payment.
export function b2bEstimate(
  product: Pick<B2BProduct, "price" | "currency" | "unit">,
  input: string,
) {
  const amount = input.trim().replace(",", ".");
  if (
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(amount) ||
    !/^\d{1,10}(?:\.\d{1,2})?$/.test(product.price) ||
    !/^[A-Z]{3}$/.test(product.currency)
  )
    return;
  const scaled = (value: string, scale: number) => {
    const [whole, part = ""] = value.split(".");
    return BigInt(whole + part.padEnd(scale, "0"));
  };
  const qty = scaled(amount, 3);
  if (!qty || (product.unit === "UNIT" && qty % 1000n !== 0n)) return;
  const cents = (scaled(product.price, 2) * qty + 500n) / 1000n;
  return (
    (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".") +
    "," +
    (cents % 100n).toString().padStart(2, "0") +
    " " +
    product.currency
  );
}
