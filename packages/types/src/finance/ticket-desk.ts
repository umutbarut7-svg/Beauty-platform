import type { MvpApiClient } from "../mvp-client.js";
import { currencyCode, object, resourceId } from "./financial-cash.js";

type Api = Pick<MvpApiClient, "request">;
const root = "/ticket-desk";
function path(businessId: string) {
  if (!resourceId(businessId)) throw new Error("İşletme seçin.");
  return root + "/" + businessId;
}
export async function listSalons(api: Api) {
  const response = await api.request<unknown>(root);
  if (!Array.isArray(response)) throw new Error("İşletmeler doğrulanamadı.");
  return response.map((item) => {
    const row = object(item);
    if (
      !resourceId(row.id) ||
      typeof row.name !== "string" ||
      typeof row.timezone !== "string"
    )
      throw new Error("İşletme doğrulanamadı.");
    const grantedAt = row.grantedAt;
    if (grantedAt !== undefined && !validGrantTime(grantedAt))
      throw new Error("Yetki dönemi doğrulanamadı.");
    return {
      id: row.id,
      name: row.name,
      timezone: row.timezone,
      ...(grantedAt ? { grantedAt } : {}),
    };
  });
}
export type Salon = Awaited<ReturnType<typeof listSalons>>[number];

export async function listAppointments(
  api: Api,
  businessId: string,
  after?: string,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Sayfa doğrulanamadı.");
  const response = object(
    await api.request<unknown>(
      path(businessId) + "/appointments" + (after ? "?after=" + after : ""),
    ),
  );
  if (
    response.businessId !== businessId ||
    !Array.isArray(response.items) ||
    response.items.length > 20 ||
    (response.nextCursor !== null && !resourceId(response.nextCursor))
  )
    throw new Error("Randevular doğrulanamadı.");
  const items = response.items.map((item) => {
    const row = object(item);
    if (
      !resourceId(row.id) ||
      typeof row.startsAt !== "string" ||
      !Number.isFinite(Date.parse(row.startsAt)) ||
      typeof row.label !== "string" ||
      (row.professional !== null && typeof row.professional !== "string")
    )
      throw new Error("Randevu doğrulanamadı.");
    return {
      id: row.id,
      startsAt: row.startsAt,
      label: row.label,
      professional: row.professional,
      currency: currencyCode(row.currency),
    };
  });
  const nextCursor = response.nextCursor;
  if (nextCursor && (nextCursor === after || nextCursor !== items.at(-1)?.id))
    throw new Error("Sonraki sayfa doğrulanamadı.");
  return { items, nextCursor };
}
export type Page = Awaited<ReturnType<typeof listAppointments>>;
export type Appointment = Page["items"][number];

export function localStart(salon: Salon, appointment: Appointment) {
  return new Intl.DateTimeFormat("tr-TR", {
    timeZone: salon.timezone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(appointment.startsAt));
}
export async function issue(
  api: Api,
  businessId: string,
  appointment: Appointment,
) {
  if (!resourceId(appointment.id)) throw new Error("Randevu seçin.");
  const response = object(
    await api.request<unknown>(
      path(businessId) + "/appointments/" + appointment.id,
      "POST",
      { expectedCurrency: currencyCode(appointment.currency) },
    ),
  );
  if (
    response.businessId !== businessId ||
    response.appointmentId !== appointment.id ||
    !resourceId(response.ticketId)
  )
    throw new Error("Adisyon kaydı doğrulanamadı.");
  return response.ticketId;
}
export async function listOperators(api: Api, businessId: string) {
  const response = object(
    await api.request<unknown>(path(businessId) + "/operators"),
  );
  if (response.businessId !== businessId || !Array.isArray(response.items))
    throw new Error("Adisyon yetkileri doğrulanamadı.");
  return response.items.map((item) => {
    const row = object(item);
    if (!resourceId(row.id) || typeof row.email !== "string")
      throw new Error("Operatör doğrulanamadı.");
    const grantedAt = row.grantedAt;
    if (grantedAt !== undefined && !validGrantTime(grantedAt))
      throw new Error("Yetki dönemi doğrulanamadı.");
    return {
      id: row.id,
      email: row.email,
      ...(grantedAt ? { grantedAt } : {}),
    };
  });
}
export async function grant(api: Api, businessId: string, email: string) {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 254)
    throw new Error("Hesap e-postasını kontrol edin.");
  const response = object(
    await api.request<unknown>(path(businessId) + "/operators", "POST", {
      email: normalized,
    }),
  );
  if (
    response.businessId !== businessId ||
    !resourceId(response.userId) ||
    response.enabled !== true
  )
    throw new Error("Yetki kaydı doğrulanamadı.");
}
function validGrantTime(value: unknown): value is string {
  return (
    typeof value === "string" &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}
export async function revoke(
  api: Api,
  businessId: string,
  userId: string,
  grantedAt?: string,
) {
  if (grantedAt !== undefined && !validGrantTime(grantedAt))
    throw new Error("Yetki dönemi doğrulanamadı.");
  if (!resourceId(userId)) throw new Error("Operatör seçin.");
  const response = object(
    await api.request<unknown>(
      path(businessId) +
        "/operators/" +
        userId +
        (grantedAt ? "?grantedAt=" + encodeURIComponent(grantedAt) : ""),
      "DELETE",
    ),
  );
  if (
    response.businessId !== businessId ||
    response.userId !== userId ||
    response.enabled !== false
  )
    throw new Error("Yetki kaldırma doğrulanamadı.");
}

export async function readIssued(
  api: Api,
  businessId: string,
  appointmentId?: string,
) {
  if (appointmentId !== undefined && !resourceId(appointmentId))
    throw new Error("Randevu doğrulanamadı.");
  const response = object(
    await api.request<unknown>(
      path(businessId) +
        "/receipts" +
        (appointmentId ? "?appointmentId=" + appointmentId : ""),
    ),
  );
  if (
    response.businessId !== businessId ||
    !Array.isArray(response.items) ||
    response.items.length > (appointmentId ? 1 : 5)
  )
    throw new Error("Adisyon kayıtları doğrulanamadı.");
  const appointments = new Set<string>(),
    tickets = new Set<string>();
  return response.items.map((value) => {
    const row = object(value);
    if (
      !resourceId(row.ticketId) ||
      !resourceId(row.appointmentId) ||
      (appointmentId && appointmentId !== row.appointmentId) ||
      appointments.has(row.appointmentId) ||
      tickets.has(row.ticketId) ||
      typeof row.createdAt !== "string" ||
      !Number.isFinite(Date.parse(row.createdAt)) ||
      new Date(row.createdAt).toISOString() !== row.createdAt
    )
      throw new Error("Adisyon kaydı doğrulanamadı.");
    appointments.add(row.appointmentId);
    tickets.add(row.ticketId);
    return {
      appointmentId: row.appointmentId,
      ticketId: row.ticketId,
      createdAt: row.createdAt,
    };
  });
}
