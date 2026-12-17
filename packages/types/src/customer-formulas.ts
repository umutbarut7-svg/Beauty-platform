import { object, resourceId } from "./finance/financial-cash.js";
import {
  validColorCode,
  validMaterialQuantity,
  parseMaterialProduct,
} from "./appointment-materials.js";
import type { InventoryUnit } from "./mvp-inventory.js";
import type { MvpApiClient } from "./mvp-client.js";

const text = (value: unknown, max: number) => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error("Boya formülü doğrulanamadı.");
  return value;
};
const time = (value: unknown) => {
  const v = text(value, 40);
  if (!Number.isFinite(Date.parse(v)))
    throw new Error("Formül tarihi doğrulanamadı.");
  return v;
};
export async function readCustomerFormulas(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
  after?: string,
) {
  if (
    !resourceId(businessId) ||
    !resourceId(customerId) ||
    (after !== undefined && !resourceId(after))
  )
    throw new Error("Müşteri formül kapsamı doğrulanamadı.");
  const row = object(
    await api.request<unknown>(
      `/businesses/${businessId}/customers/${customerId}/formulas` +
        (after ? "?after=" + after : ""),
    ),
  );
  if (row.businessId !== businessId || row.customerId !== customerId)
    throw new Error("Müşteri formül kapsamı doğrulanamadı.");
  return parseFormulaPage(row, after);
}
function parseFormulaPage(
  row: Record<string, unknown>,
  after?: string,
  copyable = false,
) {
  if (
    !Array.isArray(row.items) ||
    row.items.length > 20 ||
    !(row.nextCursor === null || resourceId(row.nextCursor)) ||
    (row.nextCursor !== null && row.nextCursor === after)
  )
    throw new Error("Müşteri formül sayfası doğrulanamadı.");
  const items = row.items.map((input: unknown) => {
    const visit = object(input);
    if (
      !resourceId(visit.appointmentId) ||
      visit.appointmentId === after ||
      !Array.isArray(visit.services) ||
      !visit.services.length ||
      visit.services.length > 4
    )
      throw new Error("Formül ziyareti doğrulanamadı.");
    const corrected = visit.correctionRevision !== undefined;
    if (
      corrected &&
      (typeof visit.correctionRevision !== "number" ||
        !Number.isSafeInteger(visit.correctionRevision) ||
        visit.correctionRevision < 1)
    )
      throw new Error("Formül düzeltmesi doğrulanamadı.");
    const services = visit.services.map((input: unknown) => {
      const group = object(input);
      if (
        !resourceId(group.serviceId) ||
        !Array.isArray(group.items) ||
        !group.items.length ||
        group.items.length > 50
      )
        throw new Error("Formül hizmeti doğrulanamadı.");
      const lines = group.items.map((input: unknown) => {
        const line = object(input);
        if (
          !resourceId(line.productId) ||
          !(line.unit === "G" || line.unit === "ML" || line.unit === "UNIT") ||
          typeof line.quantity !== "string" ||
          (!validMaterialQuantity(line.quantity, line.unit) &&
            !(corrected && !copyable && line.quantity === "0")) ||
          (corrected &&
            (typeof line.originalQuantity !== "string" ||
              !validMaterialQuantity(line.originalQuantity, line.unit))) ||
          (line.colorCode !== undefined && !validColorCode(line.colorCode))
        )
          throw new Error("Formül ürünü doğrulanamadı.");
        return {
          productId: line.productId,
          productName: text(line.productName, 120),
          sku: text(line.sku, 64),
          ...(line.brand === undefined ? {} : { brand: text(line.brand, 120) }),
          ...(typeof line.colorCode === "string"
            ? { colorCode: line.colorCode }
            : {}),
          unit: line.unit as InventoryUnit,
          quantity: line.quantity,
          ...(corrected
            ? { originalQuantity: line.originalQuantity as string }
            : {}),
        };
      });
      if (
        !lines.some((line) => line.colorCode) ||
        new Set(lines.map((line) => line.productId)).size !== lines.length
      )
        throw new Error("Renk kodu olmayan veya yinelenen formül.");
      return {
        serviceId: group.serviceId,
        serviceName: text(group.serviceName, 500),
        items: lines,
      };
    });
    if (
      new Set(services.map((service) => service.serviceId)).size !==
        services.length ||
      services.reduce((count, service) => count + service.items.length, 0) > 50
    )
      throw new Error("Yinelenen formül hizmeti.");
    return {
      appointmentId: visit.appointmentId,
      startsAt: time(visit.startsAt),
      recordedAt: time(visit.recordedAt),
      ...(corrected
        ? {
            correctionRevision: visit.correctionRevision as number,
            correctedAt: time(visit.correctedAt),
          }
        : {}),
      status: text(visit.status, 40),
      ...(visit.staffName === undefined
        ? {}
        : { staffName: text(visit.staffName, 120) }),
      services,
    };
  });
  if (new Set(items.map((visit) => visit.appointmentId)).size !== items.length)
    throw new Error("Yinelenen formül ziyareti.");
  return { items, nextCursor: row.nextCursor };
}
export type CustomerFormulaPage = Awaited<
  ReturnType<typeof readCustomerFormulas>
>;

function appointmentPath(
  businessId: string,
  appointmentId: string,
  operator: boolean,
) {
  if (!resourceId(businessId) || !resourceId(appointmentId))
    throw new Error("Formül randevusu doğrulanamadı.");
  return `/businesses/${businessId}/appointments/${appointmentId}/materials${operator ? "/operator" : ""}/formulas`;
}
export async function readAppointmentFormulas(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  appointmentId: string,
  operator = false,
  after?: string,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Formül sayfası doğrulanamadı.");
  const row = object(
    await api.request<unknown>(
      appointmentPath(businessId, appointmentId, operator) +
        (after ? "?after=" + after : ""),
    ),
  );
  if (row.businessId !== businessId || row.appointmentId !== appointmentId)
    throw new Error("Formül randevusu doğrulanamadı.");
  return parseFormulaPage(row, after, true);
}
export async function readFormulaDraft(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  appointmentId: string,
  sourceAppointmentId: string,
  serviceId: string,
  operator = false,
) {
  if (
    !resourceId(sourceAppointmentId) ||
    !resourceId(serviceId) ||
    sourceAppointmentId === appointmentId
  )
    throw new Error("Formül kaynağı doğrulanamadı.");
  const row = object(
    await api.request<unknown>(
      appointmentPath(businessId, appointmentId, operator) +
        "/" +
        sourceAppointmentId +
        "/" +
        serviceId,
    ),
  );
  if (
    row.businessId !== businessId ||
    row.appointmentId !== appointmentId ||
    row.sourceAppointmentId !== sourceAppointmentId ||
    row.serviceId !== serviceId ||
    !Array.isArray(row.items) ||
    !row.items.length ||
    row.items.length > 50
  )
    throw new Error("Formül taslağı doğrulanamadı.");
  const lines = row.items.map((input: unknown) => {
    const line = object(input);
    const product = parseMaterialProduct(line.product, businessId, operator);
    if (
      typeof line.quantity !== "string" ||
      !validMaterialQuantity(line.quantity, product.unit)
    )
      throw new Error("Formül miktarı doğrulanamadı.");
    return { product, quantity: line.quantity, serviceId };
  });
  if (
    !lines.some((line) => line.product.colorCode) ||
    new Set(lines.map((line) => line.product.id)).size !== lines.length
  )
    throw new Error("Formül ürünleri doğrulanamadı.");
  return lines;
}

// Preserve both captured and effective quantities in the private CRM timeline.
// A zero correction is a historical row, not a reusable color formula.
export function formulaQuantityLabel(line: {
  unit: InventoryUnit;
  quantity: string;
  originalQuantity?: string;
}) {
  const unit = line.unit === "G" ? "g" : line.unit === "ML" ? "ml" : "adet";
  const current = line.quantity + " " + unit;
  if (
    line.originalQuantity === undefined ||
    Number(line.originalQuantity) === Number(line.quantity)
  )
    return current;
  if (Number(line.quantity) === 0)
    return (
      current +
      " · İlk kayıt " +
      line.originalQuantity +
      " " +
      unit +
      " (kullanım iptal)"
    );
  return current + " · İlk kayıt " + line.originalQuantity + " " + unit;
}
