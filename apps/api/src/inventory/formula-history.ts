import { COLOR_CODE, QUANTITY } from "./inventory-quantities.js";

const id = /^[A-Za-z0-9_-]{1,64}$/;
function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}
function text(value: unknown, max: number): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= max;
}
type CapturedLine = {
  productId: string;
  productName: string;
  sku: string;
  brand?: string;
  colorCode?: string;
  unit: "G" | "ML" | "UNIT";
  quantity: string;
  originalQuantity?: string;
};
/** Read only the immutable actual-use receipt. Never infer a shade from a SKU,
 * or relabel a historical formula from today's editable product catalog. */
export function capturedFormulas(value: unknown, appointmentId: string) {
  const row = record(value);
  if (
    !row ||
    row.kind !== "APPOINTMENT_CONSUMPTION" ||
    row.appointmentId !== appointmentId ||
    !text(row.createdAt, 40) ||
    !Number.isFinite(Date.parse(row.createdAt)) ||
    !Array.isArray(row.items) ||
    row.items.length > 50
  )
    return null;
  const corrected = row.correctionRevision !== undefined;
  if (
    corrected &&
    (typeof row.correctionRevision !== "number" ||
      !Number.isSafeInteger(row.correctionRevision) ||
      row.correctionRevision < 1 ||
      !text(row.correctedAt, 40) ||
      !Number.isFinite(Date.parse(row.correctedAt)))
  )
    return null;
  const groups = new Map<
    string,
    { serviceId: string; serviceName: string; items: CapturedLine[] }
  >();
  const seen = new Set<string>();
  for (const input of row.items) {
    const line = record(input);
    if (
      !line ||
      typeof line.serviceId !== "string" ||
      !id.test(line.serviceId) ||
      !text(line.serviceName, 500) ||
      typeof line.productId !== "string" ||
      !id.test(line.productId) ||
      !text(line.productName, 120) ||
      !text(line.sku, 64) ||
      !(line.unit === "G" || line.unit === "ML" || line.unit === "UNIT") ||
      typeof line.quantity !== "string" ||
      !QUANTITY.test(line.quantity) ||
      (!corrected && Number(line.quantity) <= 0) ||
      (corrected &&
        (typeof line.originalQuantity !== "string" ||
          !QUANTITY.test(line.originalQuantity) ||
          Number(line.originalQuantity) <= 0 ||
          (line.unit === "UNIT" &&
            !Number.isInteger(Number(line.originalQuantity))))) ||
      (line.unit === "UNIT" && !Number.isInteger(Number(line.quantity))) ||
      (line.colorCode !== undefined &&
        (!text(line.colorCode, 40) || !COLOR_CODE.test(line.colorCode))) ||
      (line.brand !== undefined && !text(line.brand, 120))
    )
      return null;
    const key = line.serviceId + ":" + line.productId;
    if (seen.has(key)) return null;
    seen.add(key);
    const group = groups.get(line.serviceId) ?? {
      serviceId: line.serviceId,
      serviceName: line.serviceName,
      items: [],
    };
    if (group.serviceName !== line.serviceName) return null;
    group.items.push({
      productId: line.productId,
      productName: line.productName,
      sku: line.sku,
      ...(line.brand ? { brand: line.brand as string } : {}),
      ...(line.colorCode ? { colorCode: line.colorCode as string } : {}),
      unit: line.unit,
      quantity: line.quantity,
      ...(corrected
        ? { originalQuantity: line.originalQuantity as string }
        : {}),
    });
    groups.set(line.serviceId, group);
  }
  const services = [...groups.values()].filter((group) =>
    group.items.some((line) => line.colorCode),
  );
  if (!services.length) return null;
  return {
    appointmentId,
    recordedAt: row.createdAt,
    ...(corrected
      ? {
          correctionRevision: row.correctionRevision as number,
          correctedAt: row.correctedAt as string,
        }
      : {}),
    ...(text(row.staffName, 120) ? { staffName: row.staffName } : {}),
    services,
  };
}
