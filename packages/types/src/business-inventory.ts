import type { MvpApiClient } from "./mvp-client.js";
import type {
  CatalogProduct,
  StockMovement,
  ProductImportRow,
} from "./mvp-inventory.js";
import { object, resourceId, currencyCode } from "./finance/financial-cash.js";
import { parseProductRows } from "./product-import.js";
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
    description: optional(p.description, 2000),
    price: decimal(p.price),
    currency: currencyCode(p.currency),
    unit: p.unit,
    stockQuantity: decimal(p.stockQuantity),
    lowStockThreshold: decimal(p.lowStockThreshold),
    isActive: p.isActive,
    isPublic: p.isPublic,
    ...(p.b2bAvailable === undefined ? {} : { b2bAvailable: p.b2bAvailable }),
    revision: p.revision,
  };
}
export async function readProducts(
  api: Api,
  businessId: string,
  after?: string,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Invalid inventory cursor");
  return page(
    await api.request<unknown>(
      base(businessId) + (after ? "?after=" + after : ""),
    ),
    after,
    (v) => parseProduct(v, businessId),
  );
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
    reason: text(r.reason, 200),
    createdAt: r.createdAt,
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

export type ProductEdit = {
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
};
const scale = (v: string) => {
  const [whole, frac = ""] = v.split(".");
  return BigInt(whole!) * 1000n + BigInt(frac.padEnd(3, "0"));
};
const unscale = (v: bigint) =>
  (v / 1000n).toString() + "." + (v % 1000n).toString().padStart(3, "0");
export function prepareStockMovement(
  businessId: string,
  product: ScopedProduct,
  draft: StockDraft,
): ConfirmedStockMovement {
  base(businessId);
  const quantity = draft.quantity.trim().replace(",", "."),
    reason = draft.reason.trim();
  if (
    product.businessId !== businessId ||
    !resourceId(product.id) ||
    !Number.isInteger(product.revision) ||
    product.revision < 0 ||
    product.revision > 2147483646 ||
    (draft.direction !== "IN" && draft.direction !== "OUT") ||
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(quantity) ||
    scale(quantity) <= 0n ||
    (product.unit === "UNIT" && scale(quantity) % 1000n !== 0n) ||
    !reason ||
    reason.length > 200
  )
    throw new Error("Invalid stock movement");
  const current = scale(decimal(product.stockQuantity)),
    after =
      current + (draft.direction === "IN" ? scale(quantity) : -scale(quantity));
  if (after < 0n || after > 999999999999999n)
    throw new Error("Stock quantity out of bounds");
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
  };
}
export async function postStockMovement(
  api: Api,
  businessId: string,
  command: ConfirmedStockMovement,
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
      base(businessId) + "/" + productId + "/movements",
      "POST",
      { expectedRevision, idempotencyKey, direction, quantity, reason },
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
export function prepareProductImport(
  businessId: string,
  requestId: string,
  paste: string,
): ConfirmedProductImport {
  base(businessId);
  const idempotencyKey = "web-import:" + requestId;
  if (!importKey(idempotencyKey)) throw new Error("Invalid import request ID");
  return { businessId, idempotencyKey, products: parseProductRows(paste) };
}
export async function postProductImport(
  api: Api,
  businessId: string,
  command: ConfirmedProductImport,
) {
  if (
    command.businessId !== businessId ||
    !importKey(command.idempotencyKey) ||
    command.products.length < 1 ||
    command.products.length > 50
  )
    throw new Error("Product import scope mismatch");
  const r = object(
    await api.request<unknown>(base(businessId) + "/import/confirmed", "POST", {
      idempotencyKey: command.idempotencyKey,
      products: command.products,
    }),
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
