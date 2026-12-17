import { object, resourceId } from "./finance/financial-cash.js";
import type { MvpApiClient } from "./mvp-client.js";
import type { InventoryUnit } from "./mvp-inventory.js";
import { validColorCode } from "./appointment-materials.js";

type Api = Pick<MvpApiClient, "request">;
const invalid = () => new Error("Sarf düzeltme kaydı doğrulanamadı.");
const id = (value: unknown) => {
  if (!resourceId(value)) throw invalid();
  return value;
};
const label = (value: unknown, max = 200) => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw invalid();
  return value;
};
const timestamp = (value: unknown) => {
  const result = label(value, 40);
  if (!Number.isFinite(Date.parse(result))) throw invalid();
  return result;
};
const revision = (value: unknown) => {
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > 2147483647
  )
    throw invalid();
  return value;
};
const inventoryUnit = (value: unknown): InventoryUnit => {
  if (!(value === "G" || value === "ML" || value === "UNIT")) throw invalid();
  return value;
};
const max = 999999999999999n;
function milli(value: string) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * 1000n + BigInt(fraction.padEnd(3, "0"));
}
function signed(value: string) {
  return value.startsWith("-") ? -milli(value.slice(1)) : milli(value);
}
function amount(value: unknown, unit: InventoryUnit, negative = false) {
  if (
    typeof value !== "string" ||
    !(
      negative
        ? /^-?(?:0|[1-9]\d{0,12})(?:\.\d{1,3})?$/
        : /^(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/
    ).test(value) ||
    (unit === "UNIT" && signed(value) % 1000n !== 0n)
  )
    throw invalid();
  return value;
}
const path = (businessId: string, appointmentId: string) =>
  `/businesses/${id(businessId)}/appointments/${id(appointmentId)}/materials`;
function array(value: unknown, limit = 50) {
  if (!Array.isArray(value) || value.length > limit) throw invalid();
  return value as unknown[];
}
function unique(values: string[]) {
  if (new Set(values).size !== values.length) throw invalid();
}
function scoped(
  row: Record<string, unknown>,
  businessId: string,
  appointmentId: string,
) {
  if (row.businessId !== businessId || row.appointmentId !== appointmentId)
    throw invalid();
}
function readCaptured(value: unknown, corrected: boolean) {
  const row = object(value);
  const unit = inventoryUnit(row.unit),
    quantity = amount(row.quantity, unit);
  const originalQuantity = corrected
    ? amount(row.originalQuantity, unit)
    : quantity;
  if (
    milli(originalQuantity) <= 0n ||
    (row.colorCode !== undefined && !validColorCode(row.colorCode))
  )
    throw invalid();
  return {
    movementId: id(row.movementId),
    productId: id(row.productId),
    serviceId: id(row.serviceId),
    serviceName: label(row.serviceName, 500),
    productName: label(row.productName, 120),
    sku: label(row.sku, 64),
    ...(row.brand === undefined ? {} : { brand: label(row.brand, 120) }),
    ...(typeof row.colorCode === "string" ? { colorCode: row.colorCode } : {}),
    unit,
    quantity,
    originalQuantity,
    quantityAfter: amount(row.quantityAfter, unit),
  };
}
function readDifference(value: unknown) {
  const row = object(value),
    unit = inventoryUnit(row.unit);
  const before = amount(row.before, unit),
    after = amount(row.after, unit);
  const difference = amount(row.difference, unit),
    delta = milli(before) - milli(after);
  if (
    delta === 0n ||
    milli(difference) !== (delta < 0n ? -delta : delta) ||
    row.direction !== (delta > 0n ? "IN" : "OUT")
  )
    throw invalid();
  return {
    movementId: id(row.movementId),
    productId: id(row.productId),
    serviceId: id(row.serviceId),
    unit,
    before,
    after,
    difference,
    direction: row.direction as "IN" | "OUT",
  };
}
function sameDifference(
  a: ReturnType<typeof readDifference>,
  b: ReturnType<typeof readDifference>,
) {
  return (
    a.movementId === b.movementId &&
    a.productId === b.productId &&
    a.serviceId === b.serviceId &&
    a.unit === b.unit &&
    a.before === b.before &&
    a.after === b.after &&
    a.difference === b.difference &&
    a.direction === b.direction
  );
}
function readChange(value: unknown) {
  const row = object(value),
    difference = readDifference(row);
  return {
    ...difference,
    correctionMovementId: id(row.correctionMovementId),
    stockAfter: amount(row.stockAfter, difference.unit),
  };
}
function readHistoryEntry(value: unknown) {
  const row = object(value),
    lines = array(row.lines).map(readChange);
  const rev = revision(row.revision);
  if (!rev || !lines.length) throw invalid();
  unique(lines.map((line) => line.movementId));
  unique(lines.map((line) => line.correctionMovementId));
  return {
    revision: rev,
    operationId: id(row.operationId),
    previousOperationId: id(row.previousOperationId),
    createdAt: timestamp(row.createdAt),
    actorId: id(row.actorId),
    reason: label(row.reason),
    lines,
  };
}
export async function readMaterialCorrections(
  api: Api,
  businessId: string,
  appointmentId: string,
  before?: string,
) {
  if (
    before !== undefined &&
    (!/^[1-9]\d{0,9}$/.test(before) || Number(before) > 2147483647)
  )
    throw invalid();
  const row = object(
    await api.request<unknown>(
      path(businessId, appointmentId) +
        "/corrections" +
        (before ? "?before=" + before : ""),
    ),
  );
  scoped(row, businessId, appointmentId);
  const currency =
    typeof row.currency === "string" && /^[A-Z]{3}$/.test(row.currency)
      ? row.currency
      : undefined;
  const rev = revision(row.revision),
    originalOperationId = id(row.originalOperationId),
    expectedOperationId = id(row.expectedOperationId);
  const items = array(row.items).map((line) => readCaptured(line, rev > 0));
  const history = array(row.history, 10).map(readHistoryEntry);
  unique(items.map((line) => line.movementId));
  unique(history.map((entry) => entry.operationId));
  if (
    (rev === 0) !== (originalOperationId === expectedOperationId) ||
    (!before &&
      rev > 0 &&
      (history[0]?.revision !== rev ||
        history[0]?.operationId !== expectedOperationId)) ||
    history.some(
      (entry, index) =>
        entry.revision > rev ||
        (entry.revision === 1 &&
          entry.previousOperationId !== originalOperationId) ||
        (before !== undefined && entry.revision >= Number(before)) ||
        (index > 0 &&
          (history[index - 1]!.revision !== entry.revision + 1 ||
            history[index - 1]!.previousOperationId !== entry.operationId)) ||
        entry.lines.some(
          (line) =>
            !items.some(
              (original) =>
                original.movementId === line.movementId &&
                original.productId === line.productId &&
                original.serviceId === line.serviceId &&
                original.unit === line.unit,
            ),
        ),
    ) ||
    (row.nextBefore !== null &&
      (typeof row.nextBefore !== "string" ||
        history.length !== 10 ||
        row.nextBefore !== String(history.at(-1)!.revision)))
  )
    throw invalid();
  return {
    businessId,
    appointmentId,
    ...(currency ? { currency } : {}),
    originalOperationId,
    expectedOperationId,
    revision: rev,
    items,
    history,
    nextBefore: row.nextBefore as string | null,
  };
}
export type MaterialCorrectionHistory = Awaited<
  ReturnType<typeof readMaterialCorrections>
>;
export type MaterialCorrectionInput = {
  expectedOperationId: string;
  items: { movementId: string; quantity: string }[];
};
export function materialCorrectionInput(
  state: MaterialCorrectionHistory,
  values: Record<string, string>,
): MaterialCorrectionInput {
  if (
    Object.keys(values).some(
      (key) => !state.items.some((line) => line.movementId === key),
    )
  )
    throw invalid();
  const items = state.items.flatMap((line) => {
    const value = values[line.movementId];
    if (value === undefined) return [];
    const quantity = amount(value.trim().replace(",", "."), line.unit);
    return milli(quantity) === milli(line.quantity)
      ? []
      : [{ movementId: line.movementId, quantity }];
  });
  if (!items.length) throw new Error("En az bir sarf miktarını değiştirin.");
  return { expectedOperationId: state.expectedOperationId, items };
}
type CostAvailable = {
  status: "AVAILABLE";
  currency: string;
  minorUnit: number;
  products: { productId: string; beforeMinor: string; afterMinor: string }[];
  beforeMinor: string;
  afterMinor: string;
  deltaMinor: string;
};
type CostPreview = CostAvailable | { status: "UNAVAILABLE" };
function readCostPreview(
  raw: unknown,
  state: MaterialCorrectionHistory,
): CostPreview | undefined {
  // Older deployments and users without financial permission omit the field.
  if (raw === undefined) return undefined;
  const unavailable = { status: "UNAVAILABLE" } as const;
  try {
    const row = object(raw);
    if (row.status !== "AVAILABLE") return unavailable;
    if (
      !state.currency ||
      row.currency !== state.currency ||
      typeof row.minorUnit !== "number" ||
      !Number.isInteger(row.minorUnit) ||
      row.minorUnit < 0 ||
      row.minorUnit > 6
    )
      return unavailable;
    const minor = (raw: unknown) => {
      if (typeof raw !== "string" || !/^(0|[1-9]\d{0,39})$/.test(raw))
        throw invalid();
      return raw;
    };
    const items = array(row.products).map((raw) => {
      const item = object(raw);
      return {
        productId: id(item.productId),
        beforeMinor: minor(item.beforeMinor),
        afterMinor: minor(item.afterMinor),
      };
    });
    unique(items.map((item) => item.productId));
    const expected = new Set(state.items.map((item) => item.productId));
    if (
      items.length !== expected.size ||
      items.some((item) => !expected.has(item.productId))
    )
      return unavailable;
    const beforeMinor = minor(row.beforeMinor),
      afterMinor = minor(row.afterMinor);
    const deltaMinor = (BigInt(afterMinor) - BigInt(beforeMinor)).toString();
    if (
      row.deltaMinor !== deltaMinor ||
      items.reduce((sum, item) => sum + BigInt(item.beforeMinor), 0n) !==
        BigInt(beforeMinor) ||
      items.reduce((sum, item) => sum + BigInt(item.afterMinor), 0n) !==
        BigInt(afterMinor)
    )
      return unavailable;
    return {
      status: "AVAILABLE",
      currency: state.currency,
      minorUnit: row.minorUnit,
      products: items,
      beforeMinor,
      afterMinor,
      deltaMinor,
    };
  } catch {
    // A malformed monetary result cannot block a valid stock correction, but
    // never expose a partial, mismatched or fabricated sum.
    return unavailable;
  }
}
export async function previewMaterialCorrection(
  api: Api,
  state: MaterialCorrectionHistory,
  values: Record<string, string>,
  reason: string,
) {
  const input = materialCorrectionInput(state, values);
  reason = label(reason.trim());
  const row = object(
    await api.request<unknown>(
      path(state.businessId, state.appointmentId) + "/correction-preview",
      "POST",
      input,
    ),
  );
  scoped(row, state.businessId, state.appointmentId);
  if (
    row.expectedOperationId !== input.expectedOperationId ||
    typeof row.available !== "boolean"
  )
    throw invalid();
  const lines = array(row.lines).map(readDifference);
  unique(lines.map((line) => line.movementId));
  if (
    lines.length !== input.items.length ||
    lines.some((line) => {
      const old = state.items.find(
        (item) => item.movementId === line.movementId,
      );
      const proposed = input.items.find(
        (item) => item.movementId === line.movementId,
      );
      return (
        !old ||
        !proposed ||
        old.productId !== line.productId ||
        old.serviceId !== line.serviceId ||
        old.unit !== line.unit ||
        milli(old.quantity) !== milli(line.before) ||
        milli(proposed.quantity) !== milli(line.after)
      );
    })
  )
    throw invalid();
  const products = array(row.products).map((value) => {
    const product = object(value),
      unit = inventoryUnit(product.unit),
      productId = id(product.productId);
    const stockBefore = amount(product.stockBefore, unit),
      stockAfter = amount(product.stockAfter, unit, true);
    const relevant = lines.filter((line) => line.productId === productId);
    const change = relevant.reduce(
      (sum, line) => sum + milli(line.before) - milli(line.after),
      0n,
    );
    const after = signed(stockAfter),
      available = after >= 0n && after <= max;
    if (
      !relevant.length ||
      relevant.some((line) => line.unit !== unit) ||
      after !== milli(stockBefore) + change ||
      product.available !== available
    )
      throw invalid();
    return {
      productId,
      unit,
      stockBefore,
      stockAfter,
      expectedRevision: revision(product.expectedRevision),
      available,
    };
  });
  unique(products.map((product) => product.productId));
  if (
    lines.some(
      (line) =>
        !products.some((product) => product.productId === line.productId),
    ) ||
    (row.available && products.some((product) => !product.available))
  )
    throw invalid();
  const costPreview = row.available
    ? readCostPreview(row.costPreview, state)
    : undefined;
  return {
    businessId: state.businessId,
    appointmentId: state.appointmentId,
    input,
    reason,
    lines,
    products,
    available: row.available,
    ...(costPreview ? { costPreview } : {}),
  };
}
export type MaterialCorrectionPreview = Awaited<
  ReturnType<typeof previewMaterialCorrection>
>;

// An ambiguous transport result must be reconciled through the immutable
// history; retries are solely explicit and use the exact same request.
export async function confirmMaterialCorrection(
  api: Api,
  preview: MaterialCorrectionPreview,
) {
  if (
    !preview.available ||
    !preview.products.length ||
    preview.products.some((p) => !p.available)
  )
    throw invalid();
  const payload = {
    ...preview.input,
    reason: preview.reason,
    expectedProducts: preview.products.map(
      ({ productId, expectedRevision }) => ({ productId, expectedRevision }),
    ),
  };
  const row = object(
    await api.request<unknown>(
      path(preview.businessId, preview.appointmentId) + "/corrections",
      "POST",
      payload,
    ),
  );
  scoped(row, preview.businessId, preview.appointmentId);
  const lines = array(row.lines).map(readChange);
  unique(lines.map((line) => line.movementId));
  if (
    row.kind !== "APPOINTMENT_CONSUMPTION_CORRECTION" ||
    row.previousOperationId !== payload.expectedOperationId ||
    row.reason !== payload.reason ||
    !revision(row.revision) ||
    lines.length !== preview.lines.length ||
    lines.some(
      (line) =>
        !preview.lines.some((expected) => sameDifference(expected, line)),
    )
  )
    throw invalid();
  return { operationId: id(row.operationId), revision: revision(row.revision) };
}
export function findMaterialCorrection(
  state: MaterialCorrectionHistory,
  preview: MaterialCorrectionPreview,
) {
  if (
    state.businessId !== preview.businessId ||
    state.appointmentId !== preview.appointmentId
  )
    throw invalid();
  return state.history.find(
    (entry) =>
      entry.previousOperationId === preview.input.expectedOperationId &&
      entry.reason === preview.reason &&
      entry.lines.length === preview.lines.length &&
      entry.lines.every((line) =>
        preview.lines.some((expected) => sameDifference(expected, line)),
      ),
  );
}
