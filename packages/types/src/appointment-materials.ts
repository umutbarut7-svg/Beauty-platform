import { object, resourceId } from "./finance/financial-cash.js";
import type { MvpApiClient } from "./mvp-client.js";
import type {
  AppointmentConsumption,
  AppointmentConsumptionInput,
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
function endpoint(businessId: string, appointmentId: string) {
  if (!resourceId(businessId) || !resourceId(appointmentId))
    throw new Error("Sarf randevusu doğrulanamadı.");
  return `/businesses/${businessId}/appointments/${appointmentId}/materials`;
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
  const items = row.items.map(
    (item: unknown): AppointmentConsumption["items"][number] => {
      const line = object(item);
      if (
        !resourceId(line.productId) ||
        !resourceId(line.movementId) ||
        typeof line.productName !== "string" ||
        typeof line.sku !== "string" ||
        (line.unit !== "UNIT" && line.unit !== "ML" && line.unit !== "G")
      )
        throw new Error("Sarf ürün satırı doğrulanamadı.");
      return {
        ...(line.serviceId == null ? {} : service(line)),
        productId: line.productId,
        movementId: line.movementId,
        productName: line.productName,
        sku: line.sku,
        unit: line.unit,
        quantity: quantity(line.quantity),
        quantityAfter: quantity(line.quantityAfter, true),
      };
    },
  );
  if (new Set(items.map(lineKey)).size !== items.length)
    throw new Error("Yinelenen sarf satırı.");
  return {
    appointmentId,
    operationId: row.operationId,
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
) {
  const row = object(
    await api.request<unknown>(endpoint(businessId, appointmentId)),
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
) {
  return (await readMaterialContext(api, businessId, appointmentId))
    .consumption;
}
export async function recordAppointmentMaterials(
  api: Api,
  businessId: string,
  appointmentId: string,
  payload: AppointmentConsumptionInput,
) {
  const receipt = parseReceipt(
    await api.request<unknown>(
      endpoint(businessId, appointmentId),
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
