import type { MvpApiClient } from "./mvp-client.js";
import type {
  CatalogProduct,
  StockMovement,
  StockPackaging,
  ProductImportRow,
} from "./mvp-inventory.js";
import { object, resourceId, currencyCode } from "./finance/financial-cash.js";
import { parseProductRows, parseSupplyOpening } from "./product-import.js";
import { normalizeProductVariant } from "./product-variant.js";
type Api = Pick<MvpApiClient, "request">;
const decimal = (v: unknown): string => {
  if (typeof v !== "string" || !/^\d{1,16}(?:\.\d{1,3})?$/.test(v))
    throw new Error("Invalid inventory decimal");
  return v;
};
const text = (v: unknown, max: number): string => {
  if (typeof v !== "string" || v.length > max)
    throw new Error("Invalid inventory text");
  return v;
};
const optional = (v: unknown, max: number) =>
  v === null ? null : text(v, max);
const base = (businessId: string) => {
  if (!resourceId(businessId)) throw new Error("Invalid inventory scope");
  return "/businesses/" + businessId + "/products";
};
function page<T extends { id: string }>(
  input: unknown,
  after: string | undefined,
  parse: (v: unknown) => T,
) {
  const r = object(input);
  if (
    !Array.isArray(r.items) ||
    r.items.length > 50 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Invalid inventory page");
  const items = r.items.map(parse);
  if (
    items.some((v) => v.id === after) ||
    new Set(items.map((v) => v.id)).size !== items.length ||
    (r.nextCursor !== null &&
      (items.length !== 50 || items.at(-1)?.id !== r.nextCursor))
  )
    throw new Error("Invalid inventory cursor");
  return { items, nextCursor: r.nextCursor };
}
export type ScopedProduct = CatalogProduct & { businessId: string };
export function parseProduct(
  input: unknown,
  businessId: string,
): ScopedProduct {
  const p = object(input);
  if (
    p.businessId !== businessId ||
    !resourceId(p.id) ||
    !(p.unit === "UNIT" || p.unit === "ML" || p.unit === "G") ||
    typeof p.isActive !== "boolean" ||
    typeof p.isPublic !== "boolean" ||
    (p.b2bAvailable !== undefined && typeof p.b2bAvailable !== "boolean") ||
    typeof p.revision !== "number" ||
    !Number.isSafeInteger(p.revision) ||
    p.revision < 0
  )
    throw new Error("Inventory scope mismatch");
  return {
    businessId,
    id: p.id,
    sku: text(p.sku, 64),
    name: text(p.name, 120),
    brand: optional(p.brand, 120),
    ...(p.colorCode !== undefined
      ? { colorCode: optional(p.colorCode, 40) }
      : {}),
    ...normalizeProductVariant({
      modelName: p.modelName ?? undefined,
      seriesName: p.seriesName ?? undefined,
      lengthCm: p.lengthCm ?? undefined,
    }),
    ...(p.packageNetQuantity !== undefined
      ? {
          packageNetQuantity:
            p.packageNetQuantity === null
              ? null
              : decimal(p.packageNetQuantity),
        }
      : {}),
    description: optional(p.description, 2000),
    price: decimal(p.price),
    currency: currencyCode(p.currency),
    unit: p.unit,
    stockQuantity: decimal(p.stockQuantity),
    lowStockThreshold: decimal(p.lowStockThreshold),
    isActive: p.isActive,
    isPublic: p.isPublic,
    ...(typeof p.publicThumbnail === "string"
      ? { publicThumbnail: p.publicThumbnail }
      : {}),
    ...(typeof p.b2bThumbnail === "string"
      ? { b2bThumbnail: p.b2bThumbnail }
      : {}),
    ...(p.b2bAvailable === undefined ? {} : { b2bAvailable: p.b2bAvailable }),
    revision: p.revision,
  };
}
export async function readProducts(
  api: Api,
  businessId: string,
  after?: string,
  lowStock = false,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Invalid inventory cursor");
  const params = new URLSearchParams();
  if (after) params.set("after", after);
  if (lowStock) params.set("lowStock", "true");
  const query = params.toString();
  return page(
    await api.request<unknown>(base(businessId) + (query ? "?" + query : "")),
    after,
    (v) => parseProduct(v, businessId),
  );
}
// Exact tenant-scoped indexed lookup, independent of catalogue page/cursor.
// Retain code case and barcode leading zeroes; never guess a similar SKU.
export async function readProductBySku(
  api: Api,
  businessId: string,
  input: string,
) {
  const sku = input.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(sku))
    throw new Error("Geçerli barkod veya ürün kodu girin.");
  const result = object(
    await api.request<unknown>(
      base(businessId) + "/lookup?" + new URLSearchParams({ sku }),
    ),
  );
  if (result.businessId !== businessId || result.sku !== sku)
    throw new Error("Inventory lookup scope mismatch");
  if (result.product === null) return null;
  const product = parseProduct(result.product, businessId);
  if (product.sku !== sku) throw new Error("Inventory lookup code mismatch");
  return product;
}
function parsePackaging(input: unknown): StockPackaging {
  const row = object(input);
  if (
    typeof row.wholePackages !== "string" ||
    !/^(?:0|[1-9]\d{0,11})$/.test(row.wholePackages)
  )
    throw new Error("Invalid packaging receipt");
  const netQuantity = decimal(row.netQuantity);
  if (Number(netQuantity) <= 0)
    throw new Error("Invalid packaging net quantity");
  return {
    netQuantity,
    wholePackages: row.wholePackages,
    looseQuantity: decimal(row.looseQuantity),
  };
}
export function parseMovement(
  input: unknown,
  businessId: string,
  productId: string,
): StockMovement {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    r.productId !== productId ||
    !resourceId(r.id) ||
    (r.direction !== "IN" && r.direction !== "OUT") ||
    typeof r.createdAt !== "string" ||
    !Number.isFinite(Date.parse(r.createdAt))
  )
    throw new Error("Movement scope mismatch");
  return {
    id: r.id,
    direction: r.direction,
    quantity: decimal(r.quantity),
    quantityAfter: decimal(r.quantityAfter),
    ...(r.quantityBefore !== undefined
      ? { quantityBefore: decimal(r.quantityBefore) }
      : {}),
    ...(resourceId(r.actorId) ? { actorId: r.actorId } : {}),
    ...(r.packaging === undefined
      ? {}
      : { packaging: parsePackaging(r.packaging) }),
    reason: text(r.reason, 200),
    createdAt: r.createdAt,
    ...(resourceId(r.purchaseQuoteId)
      ? { purchaseQuoteId: r.purchaseQuoteId }
      : {}),
    ...(resourceId(r.appointmentId) && typeof r.serviceName === "string"
      ? {
          appointmentId: r.appointmentId,
          serviceName: text(r.serviceName, 500),
        }
      : {}),
  };
}
export async function readMovements(
  api: Api,
  businessId: string,
  productId: string,
  after?: string,
) {
  if (!resourceId(productId) || (after !== undefined && !resourceId(after)))
    throw new Error("Invalid movement scope");
  return page(
    await api.request<unknown>(
      base(businessId) +
        "/" +
        productId +
        "/movements/page" +
        (after ? "?after=" + after : ""),
    ),
    after,
    (v) => parseMovement(v, businessId, productId),
  );
}

export type RecentStockMovement = StockMovement & {
  product: Pick<ScopedProduct, "id" | "name" | "sku" | "unit" | "colorCode">;
  quantityBefore: string;
  labelSource: "CAPTURED" | "CATALOG";
};
/** A bounded private dashboard summary, not a current balance or a full history. */
export async function readRecentMovements(
  api: Api,
  businessId: string,
): Promise<RecentStockMovement[]> {
  const result = object(
    await api.request<unknown>(base(businessId) + "/movements/recent"),
  );
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 10
  )
    throw new Error("Invalid recent inventory scope");
  const items = result.items.map((input: unknown) => {
    const row = object(input);
    const product = object(row.product);
    if (
      !resourceId(product.id) ||
      !(row.labelSource === "CAPTURED" || row.labelSource === "CATALOG") ||
      !(
        product.unit === "UNIT" ||
        product.unit === "ML" ||
        product.unit === "G"
      )
    )
      throw new Error("Invalid recent stock product");
    const movement = parseMovement(row, businessId, product.id);
    const quantityBefore = decimal(row.quantityBefore);
    const before = scale(quantityBefore),
      amount = scale(movement.quantity),
      after = scale(movement.quantityAfter);
    if (
      amount <= 0n ||
      (product.unit === "UNIT" &&
        (before % 1000n || amount % 1000n || after % 1000n)) ||
      (movement.direction === "IN" ? before + amount : before - amount) !==
        after
    )
      throw new Error("Invalid recent stock balance");
    return {
      ...movement,
      quantityBefore,
      labelSource: row.labelSource,
      product: {
        id: product.id,
        sku: text(product.sku, 64),
        name: text(product.name, 120),
        unit: product.unit,
        ...(product.colorCode === undefined
          ? {}
          : { colorCode: optional(product.colorCode, 40) }),
      },
    } satisfies RecentStockMovement;
  });
  if (new Set(items.map((row) => row.id)).size !== items.length)
    throw new Error("Duplicate recent stock movement");
  return items;
}
export type ProductEdit = {
  b2bThumbnail?: string;
  name: string;
  price: string;
  lowStockThreshold: string;
  isPublic: boolean;
  isActive: boolean;
  b2bAvailable?: boolean;
};
export async function editProduct(
  api: Api,
  businessId: string,
  product: CatalogProduct,
  draft: ProductEdit,
) {
  const path = base(businessId);
  const name = draft.name.trim(),
    price = draft.price.trim().replace(",", "."),
    lowStockThreshold = draft.lowStockThreshold.trim().replace(",", ".");
  if (
    !resourceId(product.id) ||
    !Number.isInteger(product.revision) ||
    product.revision < 0 ||
    product.revision > 2147483646 ||
    !name ||
    name.length > 120 ||
    !/^\d{1,10}(?:\.\d{1,2})?$/.test(price) ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(lowStockThreshold) ||
    (product.unit === "UNIT" && /\.\d*[1-9]/.test(lowStockThreshold)) ||
    typeof draft.isPublic !== "boolean" ||
    typeof draft.isActive !== "boolean" ||
    (draft.b2bAvailable !== undefined &&
      typeof draft.b2bAvailable !== "boolean")
  )
    throw new Error("Invalid product edit");
  const r = object(
    await api.request<unknown>(path + "/" + product.id, "PATCH", {
      expectedRevision: product.revision,
      name,
      price,
      lowStockThreshold,
      isPublic: draft.isPublic,
      isActive: draft.isActive,
      ...(draft.b2bThumbnail === undefined
        ? {}
        : { b2bThumbnail: draft.b2bThumbnail }),
      ...(draft.b2bAvailable === undefined
        ? {}
        : { b2bAvailable: draft.b2bAvailable }),
    }),
  );
  if (r.id !== product.id) throw new Error("Product edit receipt mismatch");
  return { id: product.id };
}

export type StockDraft = {
  direction: "IN" | "OUT";
  quantity: string;
  reason: string;
  packaging?: StockPackaging;
};
export type ConfirmedStockMovement = {
  businessId: string;
  productId: string;
  unit: CatalogProduct["unit"];
  expectedRevision: number;
  idempotencyKey: string;
  direction: "IN" | "OUT";
  quantity: string;
  reason: string;
  expectedAfter: string;
  packaging?: StockPackaging;
};
const scale = (v: string) => {
  const [whole, frac = ""] = v.split(".");
  return BigInt(whole!) * 1000n + BigInt(frac.padEnd(3, "0"));
};
const unscale = (v: bigint) =>
  (v / 1000n).toString() + "." + (v % 1000n).toString().padStart(3, "0");
/** Exact level and shortage for both mobile and desktop, including fractional
 * stock and large quantities that cannot be compared safely as Number. */
/** Convert explicitly counted sealed packages and measured loose product
 * in the product's consumption unit. This is a quantity calculation, never an
 * estimate of actual unopened containers or a financial cost. */
export function packageQuantity(
  product: Pick<CatalogProduct, "unit" | "packageNetQuantity">,
  wholePackages: string,
  looseQuantity: string,
) {
  if (
    (product.unit !== "G" && product.unit !== "ML") ||
    !product.packageNetQuantity
  )
    throw new Error("Packaging net quantity missing");
  const whole = wholePackages.trim() || "0",
    loose = looseQuantity.trim().replace(",", ".") || "0";
  if (
    !/^(?:0|[1-9]\d{0,11})$/.test(whole) ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(loose)
  )
    throw new Error("Invalid measured packaging quantity");
  const net = scale(decimal(product.packageNetQuantity));
  const total = net * BigInt(whole) + scale(loose);
  if (net <= 0n || total <= 0n || total > 999999999999999n)
    throw new Error("Packaging quantity out of bounds");
  return {
    quantity: unscale(total),
    packaging: {
      netQuantity: unscale(net),
      wholePackages: whole,
      looseQuantity: unscale(scale(loose)),
    },
  };
}
export function stockLevel(
  product: Pick<
    ScopedProduct,
    "stockQuantity" | "lowStockThreshold" | "isActive"
  >,
) {
  const stock = scale(decimal(product.stockQuantity));
  const threshold = scale(decimal(product.lowStockThreshold));
  const status: "inactive" | "empty" | "low" | "available" = !product.isActive
    ? "inactive"
    : stock === 0n
      ? "empty"
      : stock <= threshold
        ? "low"
        : "available";
  return {
    status,
    restock: product.isActive && stock <= threshold,
    shortage: unscale(stock < threshold ? threshold - stock : 0n).replace(
      /\.?0+$/,
      "",
    ),
  };
}

/** Totals describe the loaded ledger rows, not an estimated opening balance. */
export function summarizeStockMovements(items: readonly StockMovement[]) {
  let incoming = 0n,
    outgoing = 0n;
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const amount = scale(decimal(item.quantity));
    if (item.direction === "IN") incoming += amount;
    else if (item.direction === "OUT") outgoing += amount;
    else throw new Error("Invalid stock movement direction");
  }
  const display = (n: bigint) => unscale(n).replace(/\.?0+$/, "");
  return { incoming: display(incoming), outgoing: display(outgoing) };
}

function calculateStock(
  businessId: string,
  product: ScopedProduct,
  draft: Pick<StockDraft, "direction" | "quantity">,
) {
  base(businessId);
  const quantity = draft.quantity.trim().replace(",", ".");
  if (
    product.businessId !== businessId ||
    !resourceId(product.id) ||
    !Number.isInteger(product.revision) ||
    product.revision < 0 ||
    product.revision > 2147483646 ||
    (draft.direction !== "IN" && draft.direction !== "OUT") ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(quantity) ||
    scale(quantity) <= 0n ||
    (product.unit === "UNIT" && scale(quantity) % 1000n !== 0n)
  )
    throw new Error("Invalid stock movement");
  const current = scale(decimal(product.stockQuantity)),
    after =
      current + (draft.direction === "IN" ? scale(quantity) : -scale(quantity));
  if (after < 0n || after > 999999999999999n)
    throw new Error("Stock quantity out of bounds");
  return { quantity, after, current };
}

export function stockPreview(
  businessId: string,
  product: ScopedProduct,
  draft: Pick<StockDraft, "direction" | "quantity">,
  unit: string,
) {
  if (!draft.quantity.trim()) return "";
  try {
    const { current, quantity, after } = calculateStock(
      businessId,
      product,
      draft,
    );
    const display = (v: bigint) =>
      unscale(v)
        .replace(/\.?0+$/, "")
        .replace(".", ",");
    return (
      display(current) +
      " " +
      (draft.direction === "IN" ? "+" : "−") +
      " " +
      display(scale(quantity)) +
      " = " +
      display(after) +
      " " +
      unit
    );
  } catch {
    return "Miktarı, birimi ve mevcut stoku kontrol et.";
  }
}
export function prepareStockMovement(
  businessId: string,
  product: ScopedProduct,
  draft: StockDraft,
): ConfirmedStockMovement {
  const { quantity, after } = calculateStock(businessId, product, draft);
  const reason = draft.reason.trim();
  if (draft.packaging) {
    const converted = packageQuantity(
      product,
      draft.packaging.wholePackages,
      draft.packaging.looseQuantity,
    );
    if (
      scale(converted.quantity) !== scale(quantity) ||
      scale(converted.packaging.netQuantity) !==
        scale(decimal(draft.packaging.netQuantity))
    )
      throw new Error("Packaging conversion mismatch");
  }
  if (!reason || reason.length > 200) throw new Error("Invalid stock movement");
  return {
    businessId,
    productId: product.id,
    unit: product.unit,
    expectedRevision: product.revision,
    idempotencyKey: "web-stock:" + product.id + ":" + product.revision,
    direction: draft.direction,
    quantity,
    reason,
    expectedAfter: unscale(after),
    ...(draft.packaging ? { packaging: draft.packaging } : {}),
  };
}
/** Reconcile an expressly counted total, rather than treating it as a stock
 * addition. Preserve the measured package details in the audit reason, never
 * mislabel them as packaging of the resulting delta. A matching balance has no
 * movement; the server revision must still match for every actual write. */
export function physicalStockCount(
  businessId: string,
  product: ScopedProduct,
  count: { total: string } | { wholePackages: string; looseQuantity: string },
) {
  base(businessId);
  if (
    product.businessId !== businessId ||
    !resourceId(product.id) ||
    !product.isActive ||
    !Number.isInteger(product.revision) ||
    product.revision < 0 ||
    product.revision > 2147483646 ||
    !["UNIT", "G", "ML"].includes(product.unit)
  )
    throw new Error("Ürün ve stok sürümü doğrulanamadı.");
  const current = scale(decimal(product.stockQuantity));
  let counted: bigint;
  let detail = "";
  if ("total" in count) {
    const total = count.total.trim().replace(",", ".");
    if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(total))
      throw new Error("Sayılan toplam miktarı kontrol edin.");
    counted = scale(total);
  } else {
    const whole = count.wholePackages.trim();
    const loose = count.looseQuantity.trim().replace(",", ".");
    if (
      !/^(?:0|[1-9]\d{0,11})$/.test(whole) ||
      !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(loose) ||
      product.unit === "UNIT" ||
      !product.packageNetQuantity
    )
      throw new Error("Kapalı paket ve açık miktarı kontrol edin.");
    const net = scale(decimal(product.packageNetQuantity));
    if (net <= 0n) throw new Error("Paket miktarı doğrulanamadı.");
    counted = BigInt(whole) * net + scale(loose);
    detail =
      "; " +
      whole +
      " paket × " +
      unscale(net) +
      " + " +
      unscale(scale(loose)) +
      " açık";
  }
  if (
    current > 999999999999999n ||
    counted > 999999999999999n ||
    (product.unit === "UNIT" &&
      (counted % 1000n !== 0n || current % 1000n !== 0n))
  )
    throw new Error("Sayım miktarı stok birimi veya sınırıyla uyuşmuyor.");
  const delta = counted - current;
  const before = unscale(current),
    after = unscale(counted);
  const command =
    delta === 0n
      ? null
      : prepareStockMovement(businessId, product, {
          direction: delta > 0n ? "IN" : "OUT",
          quantity: unscale(delta > 0n ? delta : -delta),
          reason:
            "Fiziksel sayım: kayıt " +
            before +
            "; sayılan " +
            after +
            detail +
            " " +
            product.unit,
        });
  return { before, counted: after, command };
}
export async function postStockMovement(
  api: Api,
  businessId: string,
  command: ConfirmedStockMovement,
) {
  return stockMovementReceipt(api, businessId, command, false);
}
export async function readStockMovementReceipt(
  api: Api,
  businessId: string,
  command: ConfirmedStockMovement,
) {
  return stockMovementReceipt(api, businessId, command, true);
}
async function stockMovementReceipt(
  api: Api,
  businessId: string,
  command: ConfirmedStockMovement,
  receiptOnly: boolean,
) {
  if (
    command.businessId !== businessId ||
    !resourceId(command.productId) ||
    command.idempotencyKey !==
      "web-stock:" + command.productId + ":" + command.expectedRevision
  )
    throw new Error("Stock movement scope mismatch");
  const {
    productId,
    expectedRevision,
    idempotencyKey,
    direction,
    quantity,
    reason,
  } = command;
  const r = object(
    await api.request<unknown>(
      base(businessId) +
        "/" +
        productId +
        "/movements" +
        (receiptOnly ? "/receipt" : ""),
      "POST",
      {
        expectedRevision,
        idempotencyKey,
        direction,
        quantity,
        reason,
        ...(command.packaging ? { packaging: command.packaging } : {}),
      },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.productId !== productId ||
    !resourceId(r.movementId) ||
    r.expectedRevision !== expectedRevision ||
    r.unit !== command.unit ||
    r.direction !== direction ||
    r.reason !== reason ||
    scale(decimal(r.quantity)) !== scale(quantity) ||
    scale(decimal(r.quantityAfter)) !== scale(command.expectedAfter)
  )
    throw new Error("Stock movement receipt mismatch");
  if (command.packaging) {
    const recorded = object(r.packaging);
    if (
      scale(decimal(recorded.netQuantity)) !==
        scale(command.packaging.netQuantity) ||
      recorded.wholePackages !== command.packaging.wholePackages ||
      scale(decimal(recorded.looseQuantity)) !==
        scale(command.packaging.looseQuantity)
    )
      throw new Error("Packaging receipt mismatch");
  }
  return { id: r.movementId, quantityAfter: decimal(r.quantityAfter) };
}

export type ConfirmedProductImport = {
  businessId: string;
  idempotencyKey: string;
  products: ProductImportRow[];
};
const importKey = (v: string) =>
  /^web-import:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    v,
  );
export { parseSupplyOpening, previewSupplyOpening } from "./product-import.js";
export function prepareProductImport(
  businessId: string,
  requestId: string,
  paste: string,
  mode: "catalog" | "supplies" = "catalog",
): ConfirmedProductImport {
  base(businessId);
  const idempotencyKey = "web-import:" + requestId;
  if (!importKey(idempotencyKey)) throw new Error("Invalid import request ID");
  return {
    businessId,
    idempotencyKey,
    products:
      mode === "supplies" ? parseSupplyOpening(paste) : parseProductRows(paste),
  };
}
export async function postProductImport(
  api: Api,
  businessId: string,
  command: ConfirmedProductImport,
) {
  return productImportReceipt(api, businessId, command, false);
}
export async function readProductImportReceipt(
  api: Api,
  businessId: string,
  command: ConfirmedProductImport,
) {
  return productImportReceipt(api, businessId, command, true);
}
async function productImportReceipt(
  api: Api,
  businessId: string,
  command: ConfirmedProductImport,
  receiptOnly: boolean,
) {
  if (
    command.businessId !== businessId ||
    !importKey(command.idempotencyKey) ||
    command.products.length < 1 ||
    command.products.length > 50
  )
    throw new Error("Product import scope mismatch");
  const r = object(
    await api.request<unknown>(
      base(businessId) + "/import/confirmed" + (receiptOnly ? "/receipt" : ""),
      "POST",
      {
        idempotencyKey: command.idempotencyKey,
        products: command.products,
      },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.idempotencyKey !== command.idempotencyKey ||
    !Array.isArray(r.items) ||
    r.items.length !== command.products.length
  )
    throw new Error("Product import receipt mismatch");
  const items = r.items.map((v, i) => {
    const item = object(v);
    if (!resourceId(item.id) || item.sku !== command.products[i]?.sku)
      throw new Error("Product import item mismatch");
    return { id: item.id, sku: command.products[i]!.sku };
  });
  if (new Set(items.map((v) => v.id)).size !== items.length)
    throw new Error("Duplicate import receipt");
  return items;
}

export type ProductCost = {
  id: string;
  revision: number;
  unit: CatalogProduct["unit"];
  currency: string;
  unitCost: string | null;
  costCurrency: string | null;
};
const costFormat = /^\d{1,10}(?:\.\d{1,6})?$/;
function parseProductCost(value: unknown, productId: string): ProductCost {
  const r = object(value);
  if (
    r.id !== productId ||
    typeof r.revision !== "number" ||
    !Number.isSafeInteger(r.revision) ||
    r.revision < 0 ||
    (r.unit !== "UNIT" && r.unit !== "ML" && r.unit !== "G") ||
    (r.unitCost !== null &&
      (typeof r.unitCost !== "string" || !costFormat.test(r.unitCost))) ||
    (r.unitCost === null) !== (r.costCurrency === null)
  )
    throw new Error("Ürün maliyeti doğrulanamadı.");
  return {
    id: productId,
    revision: r.revision,
    unit: r.unit,
    currency: currencyCode(r.currency),
    unitCost: r.unitCost,
    costCurrency: r.costCurrency === null ? null : currencyCode(r.costCurrency),
  };
}
export async function readProductCost(
  api: Api,
  businessId: string,
  productId: string,
) {
  if (!resourceId(productId)) throw new Error("Invalid product scope");
  return parseProductCost(
    await api.request(base(businessId) + "/" + productId + "/cost"),
    productId,
  );
}
export async function saveProductCost(
  api: Api,
  businessId: string,
  product: ProductCost,
  unitCost: string,
  currency: string,
) {
  if (!resourceId(product.id) || !costFormat.test(unitCost))
    throw new Error("Geçerli birim maliyeti girin.");
  const saved = parseProductCost(
    await api.request(base(businessId) + "/" + product.id + "/cost", "PATCH", {
      expectedRevision: product.revision,
      unitCost,
      currency: currencyCode(currency),
    }),
    product.id,
  );
  if (
    saved.revision !== product.revision + 1 ||
    saved.costCurrency !== currency
  )
    throw new Error("Ürün maliyetinin sonucu doğrulanamadı.");
  return saved;
}

export type ContributionDays = 1 | 7 | 30;
export const contributionPeriods = [
  { days: 1, label: "Son 24 saat" },
  { days: 7, label: "Son 7 gün" },
  { days: 30, label: "Son 30 gün" },
] as const;

export async function readServiceContribution(
  api: Api,
  businessId: string,
  after?: string,
  days: ContributionDays = 30,
) {
  if (days !== 1 && days !== 7 && days !== 30)
    throw new Error("Hizmet dönemi geçersiz.");
  const query = [
    ...(days === 30 ? [] : ["days=" + days]),
    ...(after ? ["after=" + encodeURIComponent(after)] : []),
  ].join("&");
  const r = object(
    await api.request(
      base(businessId) + "/service-contribution" + (query ? "?" + query : ""),
    ),
  );
  if (
    r.businessId !== businessId ||
    typeof r.since !== "string" ||
    typeof r.until !== "string" ||
    Date.parse(r.until) - Date.parse(r.since) !== days * 86_400_000 ||
    (r.days !== days && !(days === 30 && r.days === undefined)) ||
    typeof r.hasMore !== "boolean" ||
    !Array.isArray(r.items) ||
    r.items.length > 100
  )
    throw new Error("Hizmet katkısı doğrulanamadı.");
  function amount(value: unknown, signed = false) {
    if (
      typeof value !== "string" ||
      !(signed ? /^-?\d{1,32}$/ : /^\d{1,32}$/).test(value)
    )
      throw new Error("Hizmet katkısı tutarı doğrulanamadı.");
    return value;
  }
  const seen = new Set<string>();
  const items = r.items.map((item) => {
    const row = object(item);
    const { serviceId } = row;
    const currency = currencyCode(row.currency);
    const { minorUnit } = row;
    if (
      minorUnit !== null &&
      (typeof minorUnit !== "number" ||
        !Number.isInteger(minorUnit) ||
        minorUnit < 0 ||
        minorUnit > 6)
    )
      throw new Error("Para birimi hassasiyeti doğrulanamadı.");
    if (!resourceId(serviceId) || seen.has(serviceId + ":" + currency))
      throw new Error("Hizmet katkısı kapsamı doğrulanamadı.");
    seen.add(serviceId + ":" + currency);
    const gross = row.grossMinor == null ? null : amount(row.grossMinor);
    const discount =
      row.discountMinor == null ? null : amount(row.discountMinor);
    if (
      (gross === null && discount !== null) ||
      (gross !== null && discount !== null && BigInt(discount) > BigInt(gross))
    )
      throw new Error("Geçersiz hizmet indirimi.");
    const details: unknown = row.usage ?? [];
    if (!Array.isArray(details)) throw new Error("Geçersiz sarf listesi.");
    const usage = details.map((entry: unknown) => {
      const x = object(entry);
      if (
        !resourceId(x.productId) ||
        !(x.unit === "UNIT" || x.unit === "G" || x.unit === "ML")
      )
        throw new Error("Geçersiz sarf birimi.");
      return {
        productId: x.productId,
        productName: text(x.productName, 500),
        quantity: decimal(x.quantity),
        unit: x.unit === "UNIT" ? "adet" : x.unit.toLowerCase(),
      };
    });
    const collected = amount(row.collectedMinor);
    const refunded = amount(row.refundedMinor);
    const materials =
      row.materialMinor === null ? null : amount(row.materialMinor);
    const commission =
      row.commissionMinor === null ? null : amount(row.commissionMinor);
    const contribution =
      row.contributionMinor === null
        ? null
        : amount(row.contributionMinor, true);
    const completed = amount(row.completed);
    const missingCollection = amount(row.missingCollection);
    const missingMaterials = amount(row.missingMaterials);
    const missingCommission = amount(row.missingCommission);
    if (
      [missingCollection, missingMaterials, missingCommission].some(
        (count) => BigInt(count) > BigInt(completed),
      ) ||
      (contribution !== null &&
        (materials === null ||
          commission === null ||
          [missingCollection, missingMaterials, missingCommission].some(
            (count) => BigInt(count) !== 0n,
          ) ||
          BigInt(contribution) !==
            BigInt(collected) -
              BigInt(refunded) -
              BigInt(materials) -
              BigInt(commission)))
    )
      throw new Error("Hizmet katkısı toplamları doğrulanamadı.");
    return {
      serviceId,
      currency,
      minorUnit,
      serviceName: text(row.serviceName, 500),
      completed,
      missingCollection,
      missingMaterials,
      missingCommission,
      gross,
      discount,
      usage,
      collected,
      refunded,
      materials,
      commission,
      contribution,
    };
  });
  const parts = after?.split(".") ?? [];
  const [scope, stamp, service, currency, cursorDays] = parts;
  const time = Date.parse(r.until);
  if (
    after &&
    (scope !== businessId ||
      String(time) !== stamp ||
      !service ||
      !currency ||
      parts.length !== (days === 30 ? 4 : 5) ||
      cursorDays !== (days === 30 ? undefined : String(days)))
  )
    throw new Error("Hizmet dönemi değişti.");
  let previous = service ?? "",
    code = currency ?? "";
  for (const row of items) {
    if (
      row.serviceId < previous ||
      (row.serviceId === previous && row.currency <= code)
    )
      throw new Error("Hizmet sırası doğrulanamadı.");
    previous = row.serviceId;
    code = row.currency;
  }
  const nextCursor = r.hasMore
    ? [businessId, time, previous, code, ...(days === 30 ? [] : [days])].join(
        ".",
      )
    : null;
  if (
    (r.hasMore && items.length !== 100) ||
    (r.nextCursor ?? null) !== nextCursor
  )
    throw new Error("Hizmet sayfası doğrulanamadı.");
  return {
    items,
    days,
    since: r.since,
    until: r.until,
    hasMore: r.hasMore,
    nextCursor,
  };
}

export async function moreServiceContribution(
  api: Api,
  businessId: string,
  report: Awaited<ReturnType<typeof readServiceContribution>>,
) {
  if (!report.nextCursor || report.nextCursor.split(".")[0] !== businessId)
    throw new Error("Hizmet sayfası geçersiz.");
  const next = await readServiceContribution(
    api,
    businessId,
    report.nextCursor,
    report.days,
  );
  if (next.until !== report.until || next.since !== report.since)
    throw new Error("Hizmet dönemi değişti.");
  return { ...next, items: [...report.items, ...next.items] };
}

export function contributionTotals(
  report: Awaited<ReturnType<typeof readServiceContribution>>,
) {
  if (report.hasMore) return [];
  const groups = new Map<
    string,
    {
      currency: string;
      minorUnit: number | null;
      completed: bigint;
      incomplete: number;
      amount: bigint;
    }
  >();
  for (const row of report.items) {
    const group = groups.get(row.currency) ?? {
      currency: row.currency,
      minorUnit: row.minorUnit,
      completed: 0n,
      incomplete: 0,
      amount: 0n,
    };
    group.completed += BigInt(row.completed);
    if (row.contribution === null || group.minorUnit !== row.minorUnit)
      group.incomplete++;
    else group.amount += BigInt(row.contribution);
    groups.set(row.currency, group);
  }
  return Array.from(groups.values(), (g) => ({
    currency: g.currency,
    minorUnit: g.minorUnit,
    completed: g.completed.toString(),
    incomplete: g.incomplete,
    contribution: g.incomplete ? null : g.amount.toString(),
  }));
}

// Recovery after process death needs no device copy of the inventory command.
export type StockProof = { id: string; createdAt: string; summary: string };
export type StockProofPage = { items: StockProof[]; nextCursor: string | null };
export const stockProofNotice =
  "Yalnızca bu hesapla kaydedilen işlemler gösterilir. Makbuz görünmüyorsa stok geçmişini kontrol edin. İşlemi tekrarlamayın.";
export async function readMyStockProofs(
  api: Api,
  businessId: string,
  actorId: string,
  after?: string,
): Promise<StockProofPage> {
  const invalid = (): never => {
    throw new Error("Stok makbuzu doğrulanamadı.");
  };
  if (!resourceId(actorId) || (after !== undefined && !resourceId(after)))
    return invalid();
  const data = object(
    await api.request<unknown>(
      base(businessId) + "/receipts/mine" + (after ? "?after=" + after : ""),
    ),
  );
  if (
    data.businessId !== businessId ||
    data.actorId !== actorId ||
    !Array.isArray(data.items) ||
    data.items.length > 10
  )
    return invalid();
  const sku = (v: unknown) => text(v, 128).trim() || invalid();
  function amount(v: Record<string, unknown>) {
    const u =
      v.unit === "G"
        ? "g"
        : v.unit === "ML"
          ? "ml"
          : v.unit === "UNIT"
            ? "adet"
            : invalid();
    const q = decimal(v.quantity);
    if (scale(q) <= 0n) return invalid();
    return q.replace(".", ",") + " " + u;
  }
  const items = data.items.map((value) => {
    const r = object(value);
    if (
      !resourceId(r.id) ||
      r.id === after ||
      typeof r.createdAt !== "string" ||
      !Number.isFinite(Date.parse(r.createdAt))
    )
      return invalid();
    const receipt = { id: r.id, createdAt: r.createdAt };
    if (
      r.kind === "movement" &&
      (r.direction === "IN" || r.direction === "OUT")
    ) {
      return {
        ...receipt,
        summary: [
          sku(r.sku),
          r.direction === "IN" ? "Giriş" : "Çıkış",
          amount(r),
          "İşlem sonrası " + decimal(r.quantityAfter).replace(".", ","),
        ].join(" · "),
      };
    }
    if (
      r.kind !== "import" ||
      !Array.isArray(r.lines) ||
      !r.lines.length ||
      r.lines.length > 50
    )
      return invalid();
    const codes = new Set<string>();
    const lines = r.lines.map((item) => {
      const line = object(item),
        code = sku(line.sku);
      if (codes.has(code)) return invalid();
      codes.add(code);
      return (
        code +
        (line.opening === null ? "" : " · " + amount(object(line.opening)))
      );
    });
    return {
      ...receipt,
      summary: "Toplu kayıt · " + lines.length + " ürün\n" + lines.join("\n"),
    };
  });
  const nextCursor = data.nextCursor;
  if (
    new Set(items.map((item) => item.id)).size !== items.length ||
    (nextCursor !== null &&
      (!resourceId(nextCursor) || nextCursor !== items.at(-1)?.id))
  )
    return invalid();
  return { items, nextCursor };
}

// A previous page, logout or foreground transition may finish out of order.
export function stockProofReader(
  api: Api,
  businessId: string,
  actorId: string,
  publish: (value: StockProofPage | null | undefined) => void,
) {
  let epoch = 0;
  let inFlight: string | null = null;
  function clear() {
    inFlight = null;
    epoch++;
    publish(undefined);
  }
  async function read(after?: string) {
    if (inFlight === (after ?? "")) return;
    inFlight = after ?? "";
    const version = ++epoch;
    publish(undefined);
    try {
      const data = await readMyStockProofs(api, businessId, actorId, after);
      if (version === epoch) publish(data);
    } catch {
      if (version === epoch) publish(null);
    } finally {
      if (version === epoch) inFlight = null;
    }
  }
  return { clear, read };
}
