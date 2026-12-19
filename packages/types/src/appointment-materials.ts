import { object, resourceId } from "./finance/financial-cash.js";
import type { MvpApiClient } from "./mvp-client.js";
import { normalizeProductVariant } from "./product-variant.js";
import { retailBarcode } from "./retail-barcode.js";
import type {
  AppointmentConsumption,
  AppointmentConsumptionInput,
  InventoryUnit,
} from "./mvp-inventory.js";

type Api = Pick<MvpApiClient, "request">;
const decimal = /^\d{1,12}(?:\.\d{1,3})?$/;
function quantity(value: unknown, allowZero = false) {
  if (
    typeof value !== "string" ||
    !decimal.test(value) ||
    (!allowZero && Number(value) <= 0)
  )
    throw new Error("Geçersiz sarf miktarı.");
  return value;
}
function endpoint(businessId: string, appointmentId: string, operator = false) {
  if (!resourceId(businessId) || !resourceId(appointmentId))
    throw new Error("Sarf randevusu doğrulanamadı.");
  return `/businesses/${businessId}/appointments/${appointmentId}/materials${operator ? "/operator" : ""}`;
}
export type MaterialProduct = {
  id: string;
  businessId: string;
  name: string;
  sku: string;
  brand: string | null;
  colorCode?: string;
  modelName?: string;
  seriesName?: string;
  lengthCm?: string;
  packageNetQuantity?: string;
  unit: InventoryUnit;
  stockQuantity: string;
  isActive: true;
  lowStockThreshold?: string;
};
export async function readMaterialProducts(
  api: Api,
  businessId: string,
  appointmentId: string,
  after?: string,
  query?: string,
  operator = false,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Geçersiz sarf ürün sayfası.");
  const q = query?.trim() ?? "";
  if (q.length > 80) throw new Error("Sarf araması çok uzun.");
  const params = new URLSearchParams();
  if (after) params.set("after", after);
  if (q) params.set("q", q);
  const row = object(
    await api.request<unknown>(
      endpoint(businessId, appointmentId, operator) +
        "/products" +
        (params.toString() ? "?" + params.toString() : ""),
    ),
  );
  if (
    !Array.isArray(row.items) ||
    row.items.length > 50 ||
    !(row.nextCursor === null || resourceId(row.nextCursor))
  )
    throw new Error("Sarf ürün sayfası doğrulanamadı.");
  const items = row.items.map((input: unknown) =>
    parseMaterialProduct(input, businessId, operator),
  );
  if (
    items.some((p) => p.id === after) ||
    new Set(items.map((p) => p.id)).size !== items.length ||
    (row.nextCursor !== null &&
      (items.length !== 50 || items.at(-1)?.id !== row.nextCursor))
  )
    throw new Error("Sarf ürün sayfası yinelendi.");
  return { items, nextCursor: row.nextCursor };
}
/** Scan lookup is exact and scoped to the same appointment material
 * grant; never resolve a substring, another tenant or a numeric guess. */
export async function readMaterialBarcode(
  api: Api,
  businessId: string,
  appointmentId: string,
  code: string,
  operator = false,
): Promise<{ items: MaterialProduct[]; nextCursor: null }> {
  if (retailBarcode(code) !== code)
    throw new Error("Geçerli EAN/UPC barkodu gerekli.");
  const row = object(
    await api.request<unknown>(
      endpoint(businessId, appointmentId, operator) +
        "/products?" +
        new URLSearchParams({ sku: code }).toString(),
    ),
  );
  if (
    !Array.isArray(row.items) ||
    row.items.length > 1 ||
    row.nextCursor !== null
  )
    throw new Error("Barkod sonucu doğrulanamadı.");
  const items = row.items.map((value: unknown) =>
    parseMaterialProduct(value, businessId, operator),
  );
  if (items.some((item) => item.sku !== code))
    throw new Error("Barkod eşleşmedi.");
  return { items, nextCursor: null };
}
export function parseMaterialProduct(
  input: unknown,
  businessId: string,
  operator = false,
): MaterialProduct {
  const p = object(input);
  if (
    !resourceId(p.id) ||
    p.businessId !== businessId ||
    p.isActive !== true ||
    typeof p.name !== "string" ||
    !p.name ||
    p.name.length > 120 ||
    typeof p.sku !== "string" ||
    !p.sku ||
    p.sku.length > 64 ||
    !(
      p.brand === null ||
      (typeof p.brand === "string" && p.brand.length <= 120)
    ) ||
    !(p.colorCode == null || validColorCode(p.colorCode)) ||
    !(p.unit === "UNIT" || p.unit === "ML" || p.unit === "G")
  )
    throw new Error("Sarf ürünü doğrulanamadı.");
  return {
    id: p.id,
    businessId,
    name: p.name,
    sku: p.sku,
    brand: p.brand,
    ...(typeof p.colorCode === "string" ? { colorCode: p.colorCode } : {}),
    ...normalizeProductVariant({
      modelName: p.modelName ?? undefined,
      seriesName: p.seriesName ?? undefined,
      lengthCm: p.lengthCm ?? undefined,
    }),
    ...(p.packageNetQuantity == null
      ? {}
      : { packageNetQuantity: quantity(p.packageNetQuantity) }),
    unit: p.unit,
    stockQuantity: quantity(p.stockQuantity, true),
    isActive: true,
    ...(!operator && p.lowStockThreshold !== undefined
      ? { lowStockThreshold: quantity(p.lowStockThreshold, true) }
      : {}),
  };
}
type MaterialIdentity = {
  brand?: string | null;
  colorCode?: string | null;
  modelName?: string | null;
  seriesName?: string | null;
  lengthCm?: string | null;
  sku: string;
} & ({ name: string } | { productName: string });

function samePackageNet(left?: string, right?: string) {
  return (
    left === right ||
    (left !== undefined &&
      right !== undefined &&
      milliQuantity(left) === milliQuantity(right))
  );
}

/** A refreshed catalogue balance may replace a draft balance only when
 * the measured product identity and packaging still match. */
export function sameMaterialIdentity(
  left: MaterialProduct,
  right: MaterialProduct,
) {
  return (
    left.id === right.id &&
    left.businessId === right.businessId &&
    left.name === right.name &&
    left.sku === right.sku &&
    left.brand === right.brand &&
    left.colorCode === right.colorCode &&
    left.modelName === right.modelName &&
    left.seriesName === right.seriesName &&
    left.lengthCm === right.lengthCm &&
    left.unit === right.unit &&
    samePackageNet(left.packageNetQuantity, right.packageNetQuantity)
  );
}
export function materialProductLabel(item: MaterialIdentity | undefined) {
  if (!item) return "Ürün bilgisi bulunamadı";
  return [
    "name" in item ? item.name : item.productName,
    item.brand,
    item.seriesName,
    item.modelName,
    item.lengthCm ? item.lengthCm + " cm" : undefined,
    item.colorCode,
    item.sku,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function validColorCode(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9. /+_-]{0,39}$/.test(value) &&
    value.trim() === value
  );
}
function service(value: unknown) {
  const row = object(value);
  if (
    !resourceId(row.serviceId) ||
    typeof row.serviceName !== "string" ||
    !row.serviceName.trim()
  )
    throw new Error("Sarf hizmeti doğrulanamadı.");
  return { serviceId: row.serviceId, serviceName: row.serviceName };
}
function lineKey(line: { productId: string; serviceId?: string }) {
  return (line.serviceId ?? "") + ":" + line.productId;
}
export function materialTotal(values: string[]) {
  let total = 0;
  for (const value of values) {
    const v = value.trim().replace(",", ".");
    if (!v) continue;
    if (!decimal.test(v)) return "";
    total += Math.round(Number(v) * 1000);
    if (!Number.isSafeInteger(total)) return "";
  }
  return (total / 1000).toString();
}
export function validMaterialQuantity(value: string, unit: InventoryUnit) {
  const normalized = value.trim().replace(",", ".");
  if (
    !/^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/.test(normalized) ||
    Number(normalized) <= 0 ||
    (unit === "UNIT" && !Number.isInteger(Number(normalized)))
  )
    return null;
  return normalized;
}

// Preview measured consumption from the read-only material product without
// requiring inventory-management revision data or financial fields.
export function materialBalancePreview(
  product: MaterialProduct,
  total: string,
  unit: string,
) {
  if (!total || total === "0") return "";
  const normalized = validMaterialQuantity(total, product.unit);
  if (!normalized || !decimal.test(product.stockQuantity))
    return "Miktarı, birimi ve mevcut stoku kontrol et.";
  const scale = (value: string) => {
    const [whole, fraction = ""] = value.split(".");
    return BigInt(whole!) * 1000n + BigInt(fraction.padEnd(3, "0"));
  };
  const after = scale(product.stockQuantity) - scale(normalized);
  if (after < 0n) return "Miktarı, birimi ve mevcut stoku kontrol et.";
  const display = (value: bigint) => {
    const fraction = (value % 1000n)
      .toString()
      .padStart(3, "0")
      .replace(/0+$/, "");
    return (value / 1000n).toString() + (fraction ? "," + fraction : "");
  };
  return `${display(scale(product.stockQuantity))} − ${display(scale(normalized))} = ${display(after)} ${unit}`;
}
export type MaterialDraftLine = {
  serviceId?: string;
  product: MaterialProduct;
  quantity: string;
};

export type MaterialRecipeLine = {
  productId: string;
  productName: string;
  sku: string;
  brand: string | null;
  colorCode: string | null;
  modelName?: string;
  seriesName?: string;
  lengthCm?: string;
  unit: InventoryUnit;
  quantity: string;
  variantAvailable: boolean;
};
export type MaterialRecipe = { revision: number; items: MaterialRecipeLine[] };
function recipeEndpoint(businessId: string, serviceId: string) {
  if (!resourceId(businessId) || !resourceId(serviceId))
    throw new Error("Sarf reçetesi kapsamı doğrulanamadı.");
  return `/businesses/${businessId}/products/service-material-recipes/${serviceId}`;
}
function variantKey(line: MaterialRecipeLine) {
  return JSON.stringify([line.sku, line.unit, line.brand, line.colorCode]);
}
function parseRecipe(
  input: unknown,
  businessId: string,
  serviceId: string,
): MaterialRecipe {
  const row = object(input);
  if (
    row.businessId !== businessId ||
    row.serviceId !== serviceId ||
    typeof row.revision !== "number" ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    row.revision > 2147483647 ||
    !Array.isArray(row.items) ||
    row.items.length > 50 ||
    (!row.revision && row.items.length)
  )
    throw new Error("Sarf reçetesi doğrulanamadı.");
  const items = row.items.map((item: unknown) => {
    const line = object(item);
    if (
      !resourceId(line.productId) ||
      typeof line.productName !== "string" ||
      !line.productName ||
      line.productName.length > 120 ||
      typeof line.sku !== "string" ||
      !line.sku ||
      line.sku.length > 64 ||
      !(
        line.brand === null ||
        (typeof line.brand === "string" && line.brand.length <= 120)
      ) ||
      !(line.colorCode === null || validColorCode(line.colorCode)) ||
      !(line.unit === "UNIT" || line.unit === "G" || line.unit === "ML") ||
      typeof line.variantAvailable !== "boolean" ||
      typeof line.quantity !== "string" ||
      !validMaterialQuantity(line.quantity, line.unit)
    )
      throw new Error("Sarf reçetesi ürünü doğrulanamadı.");
    return {
      productId: line.productId,
      productName: line.productName,
      sku: line.sku,
      brand: line.brand,
      colorCode: line.colorCode,
      ...normalizeProductVariant({
        modelName: line.modelName ?? undefined,
        seriesName: line.seriesName ?? undefined,
        lengthCm: line.lengthCm ?? undefined,
      }),
      unit: line.unit as InventoryUnit,
      quantity: line.quantity,
      variantAvailable: line.variantAvailable,
    };
  });
  if (new Set(items.map((line) => line.productId)).size !== items.length)
    throw new Error("Yinelenen reçete ürünü.");
  return { revision: row.revision, items };
}
export async function readMaterialRecipe(
  api: Api,
  businessId: string,
  serviceId: string,
) {
  return parseRecipe(
    await api.request<unknown>(recipeEndpoint(businessId, serviceId)),
    businessId,
    serviceId,
  );
}
export async function saveMaterialRecipe(
  api: Api,
  businessId: string,
  serviceId: string,
  recipe: MaterialRecipe,
) {
  if (
    !Number.isSafeInteger(recipe.revision) ||
    recipe.revision < 0 ||
    recipe.revision >= 2147483647 ||
    recipe.items.length > 50 ||
    new Set(recipe.items.map((item) => item.productId)).size !==
      recipe.items.length
  )
    throw new Error("Sarf reçetesini kontrol et.");
  const items = recipe.items.map((item) => {
    const quantity = validMaterialQuantity(item.quantity, item.unit);
    if (!resourceId(item.productId) || !quantity || !item.variantAvailable)
      throw new Error("Geçerli ürün varyantı ve pozitif miktar seç.");
    return {
      productId: item.productId,
      quantity,
      expectedVariant: variantKey(item),
    };
  });
  const saved = parseRecipe(
    await api.request<unknown>(recipeEndpoint(businessId, serviceId), "PUT", {
      expectedRevision: recipe.revision,
      items,
    }),
    businessId,
    serviceId,
  );
  if (
    saved.revision !== recipe.revision + 1 ||
    saved.items.length !== items.length ||
    items.some(
      (expected) =>
        !saved.items.some(
          (actual) =>
            actual.productId === expected.productId &&
            actual.variantAvailable &&
            variantKey(actual) === expected.expectedVariant &&
            recipe.items.some(
              (original) =>
                original.productId === actual.productId &&
                original.modelName === actual.modelName &&
                original.seriesName === actual.seriesName &&
                original.lengthCm === actual.lengthCm,
            ) &&
            materialTotal([actual.quantity]) ===
              materialTotal([expected.quantity]),
        ),
    )
  )
    throw new Error("Sarf reçetesi kaydı doğrulanamadı. Güncel kaydı yükle.");
  return saved;
}

export async function readMaterialSuggestions(
  api: Api,
  businessId: string,
  appointmentId: string,
  serviceId: string,
  operator = false,
): Promise<MaterialDraftLine[]> {
  if (!resourceId(serviceId))
    throw new Error("Sarf önerisi hizmeti doğrulanamadı.");
  const row = object(
    await api.request<unknown>(
      endpoint(businessId, appointmentId, operator) +
        "/suggestions/" +
        serviceId,
    ),
  );
  if (
    row.businessId !== businessId ||
    row.appointmentId !== appointmentId ||
    row.serviceId !== serviceId ||
    typeof row.revision !== "number" ||
    !Number.isSafeInteger(row.revision) ||
    row.revision < 0 ||
    !Array.isArray(row.items) ||
    row.items.length > 50 ||
    (row.revision === 0 && row.items.length !== 0)
  )
    throw new Error("Sarf önerisinin kapsamı doğrulanamadı.");
  const lines = row.items.map((input: unknown) => {
    const line = object(input);
    const product = parseMaterialProduct(line.product, businessId, operator);
    const amount =
      typeof line.quantity === "string" &&
      validMaterialQuantity(line.quantity, product.unit);
    if (!amount) throw new Error("Sarf önerisi miktarı doğrulanamadı.");
    return { serviceId, product, quantity: amount };
  });
  if (new Set(lines.map((line) => line.product.id)).size !== lines.length)
    throw new Error("Yinelenen sarf önerisi.");
  return lines;
}

// Suggestions are editable draft quantities, not stock writes. A service
// with manually entered lines must never be silently replaced by a template.
export function appendMaterialSuggestions(
  current: readonly MaterialDraftLine[],
  suggestions: readonly MaterialDraftLine[],
  businessId: string,
  serviceId: string,
): MaterialDraftLine[] | null {
  if (
    !resourceId(businessId) ||
    !resourceId(serviceId) ||
    !suggestions.length ||
    current.length + suggestions.length > 50 ||
    current.some(
      (line) =>
        !resourceId(line.serviceId) ||
        line.serviceId === serviceId ||
        line.product.businessId !== businessId,
    ) ||
    suggestions.some(
      (line) =>
        line.serviceId !== serviceId ||
        line.product.businessId !== businessId ||
        !validMaterialQuantity(line.quantity, line.product.unit),
    )
  )
    return null;
  const fresh = new Map(
    suggestions.map((line) => [line.product.id, line.product]),
  );
  if (fresh.size !== suggestions.length) return null;
  // A shared product uses the current balance for every service, without
  // changing any manually entered amount. Reject changed variant identities.
  for (const { product } of current) {
    const next = fresh.get(product.id);
    if (next && !sameMaterialIdentity(next, product)) return null;
  }
  return [
    ...current.map((line) => ({
      ...line,
      product: fresh.get(line.product.id) ?? line.product,
    })),
    ...suggestions,
  ];
}
export function validMaterialDraft(lines: MaterialDraftLine[]) {
  if (!lines.length || lines.length > 50) return false;
  const seen = new Set<string>();
  const byProduct = new Map<
    string,
    { product: MaterialProduct; values: string[] }
  >();
  for (const line of lines) {
    const amount = validMaterialQuantity(line.quantity, line.product.unit);
    const key = lineKey({
      productId: line.product.id,
      serviceId: line.serviceId,
    });
    if (!amount || seen.has(key)) return false;
    seen.add(key);
    const existing = byProduct.get(line.product.id);
    if (existing) {
      if (
        !sameMaterialIdentity(existing.product, line.product) ||
        existing.product.stockQuantity !== line.product.stockQuantity
      )
        return false;
      existing.values.push(amount);
    } else
      byProduct.set(line.product.id, {
        product: line.product,
        values: [amount],
      });
  }
  for (const { product, values } of byProduct.values()) {
    const total = materialTotal(values);
    if (!total || Number(total) > Number(product.stockQuantity)) return false;
  }
  return true;
}
function parseReceipt(
  value: unknown,
  appointmentId: string,
): AppointmentConsumption {
  const row = object(value);
  if (
    row.kind !== "APPOINTMENT_CONSUMPTION" ||
    row.appointmentId !== appointmentId ||
    !resourceId(row.operationId) ||
    !resourceId(row.serviceId) ||
    typeof row.serviceName !== "string" ||
    typeof row.reason !== "string" ||
    typeof row.createdAt !== "string" ||
    !Number.isFinite(Date.parse(row.createdAt)) ||
    !Array.isArray(row.items) ||
    (row.noMaterials === true) !== (row.items.length === 0) ||
    row.items.length > 50
  )
    throw new Error("Randevu sarf kaydı doğrulanamadı.");
  const corrected = row.correctionRevision !== undefined;
  if (
    corrected &&
    (!resourceId(row.originalOperationId) ||
      typeof row.correctionRevision !== "number" ||
      !Number.isSafeInteger(row.correctionRevision) ||
      row.correctionRevision < 1 ||
      row.originalOperationId === row.operationId ||
      typeof row.correctedAt !== "string" ||
      !Number.isFinite(Date.parse(row.correctedAt)))
  )
    throw new Error("Sarf düzeltme kaydı doğrulanamadı.");
  const items = row.items.map(
    (item: unknown): AppointmentConsumption["items"][number] => {
      const line = object(item);
      if (
        !resourceId(line.productId) ||
        !resourceId(line.movementId) ||
        typeof line.productName !== "string" ||
        typeof line.sku !== "string" ||
        (line.brand !== undefined &&
          (typeof line.brand !== "string" ||
            !line.brand.trim() ||
            line.brand.length > 120)) ||
        (line.colorCode !== undefined && !validColorCode(line.colorCode)) ||
        (line.unit !== "UNIT" && line.unit !== "ML" && line.unit !== "G")
      )
        throw new Error("Sarf ürün satırı doğrulanamadı.");
      return {
        ...(line.serviceId == null ? {} : service(line)),
        productId: line.productId,
        movementId: line.movementId,
        productName: line.productName,
        sku: line.sku,
        ...(typeof line.brand === "string" ? { brand: line.brand } : {}),
        ...(typeof line.colorCode === "string"
          ? { colorCode: line.colorCode }
          : {}),
        ...(line.packageNetQuantity === undefined
          ? {}
          : { packageNetQuantity: quantity(line.packageNetQuantity) }),
        unit: line.unit,
        quantity: quantity(line.quantity),
        ...(corrected
          ? { originalQuantity: quantity(line.originalQuantity) }
          : {}),
        quantityAfter: quantity(line.quantityAfter, true),
      };
    },
  );
  if (new Set(items.map(lineKey)).size !== items.length)
    throw new Error("Yinelenen sarf satırı.");
  return {
    appointmentId,
    operationId: row.operationId,
    ...(corrected
      ? {
          originalOperationId: row.originalOperationId as string,
          correctionRevision: row.correctionRevision as number,
          correctedAt: row.correctedAt as string,
        }
      : {}),
    serviceId: row.serviceId,
    serviceName: row.serviceName,
    reason: row.reason,
    createdAt: row.createdAt,
    ...(row.noMaterials === true ? { noMaterials: true as const } : {}),
    items,
  };
}
export async function readMaterialContext(
  api: Api,
  businessId: string,
  appointmentId: string,
  operator = false,
) {
  const row = object(
    await api.request<unknown>(endpoint(businessId, appointmentId, operator)),
  );
  const options: unknown = row.services ?? [];
  if (!Array.isArray(options) || options.length > 4)
    throw new Error("Geçersiz hizmet listesi.");
  const services = options.map(service);
  if (new Set(services.map((x) => x.serviceId)).size !== services.length)
    throw new Error("Yinelenen hizmet.");
  return {
    services,
    consumption:
      row.consumption === null
        ? null
        : parseReceipt(row.consumption, appointmentId),
  };
}
export async function readAppointmentMaterials(
  api: Api,
  businessId: string,
  appointmentId: string,
  operator = false,
) {
  return (await readMaterialContext(api, businessId, appointmentId, operator))
    .consumption;
}
type InitialCostPreview =
  | { status: "UNAVAILABLE" }
  | {
      status: "AVAILABLE";
      currency: string;
      minorUnit: number;
      products: { productId: string; costMinor: string }[];
      totalMinor: string;
    };
function milliQuantity(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 1000n + BigInt(fraction.padEnd(3, "0"));
}
function readInitialCost(
  value: unknown,
  productIds: Set<string>,
): InitialCostPreview | undefined {
  if (value === undefined) return undefined;
  try {
    const row = object(value);
    if (
      row.status !== "AVAILABLE" ||
      typeof row.currency !== "string" ||
      !/^[A-Z]{3}$/.test(row.currency) ||
      typeof row.minorUnit !== "number" ||
      !Number.isInteger(row.minorUnit) ||
      row.minorUnit < 0 ||
      row.minorUnit > 6 ||
      !Array.isArray(row.products) ||
      row.products.length !== productIds.size
    )
      return { status: "UNAVAILABLE" };
    const minor = (value: unknown) => {
      if (typeof value !== "string" || !/^\d{1,32}$/.test(value))
        throw new Error("Invalid cost");
      return value;
    };
    const seen = new Set<string>();
    const products = row.products.map((input: unknown) => {
      const p = object(input);
      if (
        !resourceId(p.productId) ||
        !productIds.has(p.productId) ||
        seen.has(p.productId)
      )
        throw new Error("Invalid cost product");
      seen.add(p.productId);
      return { productId: p.productId, costMinor: minor(p.costMinor) };
    });
    const totalMinor = minor(row.totalMinor);
    if (
      products.reduce((sum, product) => sum + BigInt(product.costMinor), 0n) !==
      BigInt(totalMinor)
    )
      throw new Error("Invalid cost total");
    return {
      status: "AVAILABLE",
      currency: row.currency,
      minorUnit: row.minorUnit,
      totalMinor,
      products,
    };
  } catch {
    return { status: "UNAVAILABLE" };
  }
}
export async function previewAppointmentMaterials(
  api: Api,
  businessId: string,
  appointmentId: string,
  payload: AppointmentConsumptionInput,
  operator = false,
) {
  if (
    payload.noMaterials ||
    payload.expectedProducts ||
    !payload.items.length ||
    payload.items.length > 50
  )
    throw new Error("Sarf önizleme listesi geçersiz.");
  const expected = new Map<string, bigint>();
  for (const line of payload.items) {
    if (!resourceId(line.productId)) throw new Error("Sarf ürünü geçersiz.");
    expected.set(
      line.productId,
      (expected.get(line.productId) ?? 0n) +
        milliQuantity(quantity(line.quantity)),
    );
  }
  const row = object(
    await api.request<unknown>(
      endpoint(businessId, appointmentId, operator) + "/preview",
      "POST",
      payload,
    ),
  );
  if (
    row.businessId !== businessId ||
    row.appointmentId !== appointmentId ||
    (operator && row.costPreview !== undefined) ||
    !Array.isArray(row.products) ||
    row.products.length !== expected.size
  )
    throw new Error("Sarf önizlemesi doğrulanamadı.");
  const seen = new Set<string>();
  const products = row.products.map((input: unknown) => {
    const p = object(input);
    if (
      !resourceId(p.productId) ||
      !expected.has(p.productId) ||
      typeof p.productName !== "string" ||
      !p.productName.trim() ||
      p.productName.length > 120 ||
      typeof p.sku !== "string" ||
      !p.sku.trim() ||
      p.sku.length > 64 ||
      !(
        p.brand === null ||
        (typeof p.brand === "string" && p.brand.length <= 120)
      ) ||
      !(p.colorCode === null || validColorCode(p.colorCode)) ||
      seen.has(p.productId) ||
      !(p.unit === "UNIT" || p.unit === "G" || p.unit === "ML") ||
      typeof p.expectedRevision !== "number" ||
      !Number.isSafeInteger(p.expectedRevision) ||
      p.expectedRevision < 0 ||
      p.expectedRevision > 2147483646
    )
      throw new Error("Sarf stok önizlemesi doğrulanamadı.");
    const used = quantity(p.quantity),
      before = quantity(p.stockBefore, true),
      after = quantity(p.stockAfter, true);
    if (
      milliQuantity(used) !== expected.get(p.productId) ||
      milliQuantity(before) - milliQuantity(after) !== milliQuantity(used) ||
      (p.unit === "UNIT" &&
        [used, before, after].some((v) => milliQuantity(v) % 1000n !== 0n))
    )
      throw new Error("Sarf stok farkı doğrulanamadı.");
    seen.add(p.productId);
    return {
      productId: p.productId,
      productName: p.productName,
      sku: p.sku,
      brand: p.brand,
      colorCode: p.colorCode,
      ...normalizeProductVariant({
        modelName: p.modelName ?? undefined,
        seriesName: p.seriesName ?? undefined,
        lengthCm: p.lengthCm ?? undefined,
      }),
      ...(p.packageNetQuantity == null
        ? {}
        : { packageNetQuantity: quantity(p.packageNetQuantity) }),
      unit: p.unit as InventoryUnit,
      quantity: used,
      stockBefore: before,
      stockAfter: after,
      expectedRevision: p.expectedRevision,
    };
  });
  return {
    products,
    costPreview: readInitialCost(row.costPreview, seen),
    expectedProducts: products.map(({ productId, expectedRevision }) => ({
      productId,
      expectedRevision,
    })),
  };
}
export function materialPreviewMatchesProduct(
  preview: Awaited<
    ReturnType<typeof previewAppointmentMaterials>
  >["products"][number],
  product: MaterialProduct,
) {
  return (
    preview.productId === product.id &&
    preview.productName === product.name &&
    preview.sku === product.sku &&
    preview.brand === product.brand &&
    (preview.colorCode ?? null) === (product.colorCode ?? null) &&
    preview.modelName === product.modelName &&
    preview.seriesName === product.seriesName &&
    preview.lengthCm === product.lengthCm &&
    samePackageNet(preview.packageNetQuantity, product.packageNetQuantity) &&
    preview.unit === product.unit
  );
}
export async function recordAppointmentMaterials(
  api: Api,
  businessId: string,
  appointmentId: string,
  payload: AppointmentConsumptionInput,
  operator = false,
) {
  const receipt = parseReceipt(
    await api.request<unknown>(
      endpoint(businessId, appointmentId, operator),
      "POST",
      payload,
    ),
    appointmentId,
  );
  const requested = new Map(
    payload.items.map((line) => [lineKey(line), quantity(line.quantity)]),
  );
  if (
    receipt.reason !== payload.reason.trim() ||
    (receipt.noMaterials === true) !== (payload.noMaterials === true) ||
    requested.size !== payload.items.length ||
    requested.size !== receipt.items.length ||
    receipt.items.some(
      (line) =>
        Number(
          requested.get(lineKey(line)) ??
            (line.serviceId === receipt.serviceId
              ? requested.get(":" + line.productId)
              : undefined),
        ) !== Number(line.quantity),
    )
  )
    throw new Error("Sarf yanıtı onaylanan listeyle eşleşmiyor.");
  return receipt;
}
