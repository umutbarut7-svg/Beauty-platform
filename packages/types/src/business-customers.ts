import type { MvpApiClient, MvpBooking } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";

export type BusinessCustomer = {
  id: string;
  businessId: string;
  updatedAt?: string;
  firstName: string | null;
  lastName: string | null;
  accountEmail?: string | null;
  alternateEmail?: string | null;
  email?: string | null;
  phone?: string | null;
  fullSalonSource?: {
    rowNumber: number;
    originalPhone: string;
    originalEmail: string;
    fileNo: string;
    contactReview: boolean;
  } | null;
  notes?: string | null;
  tags?: Array<{ tag: { id: string; name: string } }>;
};

export async function readRecoveryCandidates(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
) {
  if (!resourceId(businessId)) throw new Error("Invalid customer scope");
  const result = object(
    await api.request<unknown>(
      `/businesses/${encodeURIComponent(businessId)}/growth/retention/candidates`,
    ),
  );
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 20 ||
    typeof result.hasMore !== "boolean" ||
    (result.hasMore && result.items.length !== 20)
  )
    throw new Error("Invalid recovery candidates");
  const seen = new Set<string>();
  const items = result.items.map((item) => {
    const row = object(item);
    const { id, firstName, lastName, serviceName, lastVisitAt } = row;
    if (
      !resourceId(id) ||
      seen.has(id) ||
      (firstName !== null && typeof firstName !== "string") ||
      (lastName !== null && typeof lastName !== "string") ||
      typeof serviceName !== "string" ||
      !serviceName.trim() ||
      typeof lastVisitAt !== "string" ||
      !Number.isFinite(Date.parse(lastVisitAt))
    )
      throw new Error("Invalid recovery candidate");
    seen.add(id);
    return {
      id,
      name:
        [firstName, lastName].filter(Boolean).join(" ") || "Müşteri profili",
      serviceName,
      lastVisitAt,
    };
  });
  return { items, hasMore: result.hasMore };
}

type CustomerPage = {
  items: BusinessCustomer[];
  page: number;
  pages: number;
  activityVersion?: number;
  retailActivityVersion?: number;
};

export const hasCustomerActivity = (
  result: Pick<CustomerPage, "activityVersion">,
) => result.activityVersion === 1 || result.activityVersion === 2;

export type CustomerDetail = {
  customer: BusinessCustomer;
  recentAppointments?: MvpBooking[];
  summary: {
    completedAppointments: number;
    upcomingAppointments: number;
    totalAppointments?: number;
    cancelledAppointments?: number;
    noShowAppointments?: number;
    lastVisitAt?: string | null;
    nextAppointmentAt?: string | null;
    completedValuesByCurrency?: Array<{
      currency: string;
      completedAppointmentValue: string | null;
    }>;
  };
};

export async function listBusinessCustomers(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  search: string,
  page: number,
) {
  if (
    !resourceId(businessId) ||
    !Number.isSafeInteger(page) ||
    page < 1 ||
    search.length > 100 ||
    search.length === 1
  )
    throw new Error("Invalid customer list scope");
  const path = `/businesses/${encodeURIComponent(businessId)}/customers`;
  const query = new URLSearchParams({ page: String(page), limit: "25" });
  if (search) query.set("search", search);
  const result = await api.request<CustomerPage>(`${path}?${query}`);
  if (
    !Array.isArray(result.items) ||
    result.items.length > 25 ||
    result.page !== page ||
    !Number.isSafeInteger(result.pages) ||
    result.pages < 0 ||
    result.items.some(
      (item) => item.businessId !== businessId || !resourceId(item.id),
    ) ||
    new Set(result.items.map((item) => item.id)).size !== result.items.length
  )
    throw new Error("Customer list scope mismatch");
  return result;
}

export async function readBusinessCustomer(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
) {
  const path = `/businesses/${encodeURIComponent(businessId)}/customers`;
  const result = await api.request<CustomerDetail>(
    `${path}/${encodeURIComponent(customerId)}`,
  );
  if (
    result.customer.businessId !== businessId ||
    result.customer.id !== customerId ||
    result.recentAppointments?.some((item) => item.businessId !== businessId)
  )
    throw new Error("Customer detail scope mismatch");
  return result;
}

export type BusinessBooking = MvpBooking & {
  businessCustomerId?: string | null;
  customer?: { id: string; user?: { email?: string | null } | null };
};

export function businessBookingEmail(
  item: BusinessBooking,
  businessId: string,
) {
  if (item.businessId !== businessId || !item.customer?.id) return null;
  return item.customer.user?.email?.trim() || null;
}

export type CustomerActivitySection =
  "appointments" | "services" | "payments" | "retail" | "operations";

export type CustomerAppointment = MvpBooking & {
  businessCustomerId: string;
  endsAt: string;
  location: { name: string } | null;
  staff: { displayName: string } | null;
};

type AppointmentReference = {
  id: string;
  businessId: string;
  businessCustomerId: string;
  service: { name: string };
};

type CustomerPayment = {
  id: string;
  businessId: string;
  businessCustomerId: string;
  appointmentId: string;
  serviceName: string;
  type: "CHARGE" | "REFUND";
  amountMinor: string;
  currency: string;
  minorUnit: number | null;
  createdAt: string;
};

type CustomerOperation = {
  id: string;
  businessId: string;
  appointment: AppointmentReference;
  changedAt: string;
  fromStatus: string | null;
  toStatus: string;
};

export type CustomerRetailActivity = {
  id: string;
  businessId: string;
  businessCustomerId: string;
  ticketId: string;
  type: "SALE" | "CHARGE" | "REFUND";
  amountMinor: string;
  currency: string;
  minorUnit: number | null;
  createdAt: string;
};
export type CustomerActivityItem =
  | CustomerAppointment
  | CustomerPayment
  | CustomerOperation
  | CustomerRetailActivity;
type ActivityPage = {
  items: CustomerActivityItem[];
  nextCursor: string | null;
};

function customerPath(businessId: string, customerId: string) {
  return `/businesses/${encodeURIComponent(businessId)}/customers/${encodeURIComponent(customerId)}`;
}

function belongsTo(
  row: { businessId: string; businessCustomerId?: string | null },
  businessId: string,
  customerId: string,
) {
  return row.businessId === businessId && row.businessCustomerId === customerId;
}

export async function readCustomerActivity(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
  section: CustomerActivitySection,
  cursor?: string,
) {
  const query = new URLSearchParams({ section });
  if (cursor) query.set("cursor", cursor);
  const page = await api.request<ActivityPage>(
    `${customerPath(businessId, customerId)}/activity?${query}`,
  );
  if (
    !Array.isArray(page.items) ||
    page.items.length > 25 ||
    !(
      page.nextCursor === null ||
      (typeof page.nextCursor === "string" &&
        /^[A-Za-z0-9_-]{1,512}$/.test(page.nextCursor) &&
        page.nextCursor !== cursor)
    ) ||
    new Set(page.items.map((row) => row.id)).size !== page.items.length ||
    page.items.some((row) => {
      if (!resourceId(row.id)) return true;
      if (row.businessId !== businessId) return true;
      if (section === "retail")
        return !(
          "ticketId" in row &&
          belongsTo(row, businessId, customerId) &&
          /^[A-Za-z0-9_-]{1,64}$/.test(row.ticketId) &&
          ["SALE", "CHARGE", "REFUND"].includes(row.type) &&
          typeof row.amountMinor === "string" &&
          /^\d{1,40}$/.test(row.amountMinor) &&
          /^[A-Z]{3}$/.test(row.currency) &&
          Number.isFinite(Date.parse(row.createdAt))
        );
      if ("ticketId" in row) return true;
      if (section === "operations")
        return !(
          "appointment" in row &&
          belongsTo(row.appointment, businessId, customerId)
        );
      if ("appointment" in row || !belongsTo(row, businessId, customerId))
        return true;
      return (section === "payments") !== "appointmentId" in row;
    })
  )
    throw new Error("Customer activity scope mismatch");
  return page;
}

export async function readCustomerAppointment(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
  appointmentId: string,
) {
  const row = await api.request<CustomerAppointment>(
    `${customerPath(businessId, customerId)}/appointments/${encodeURIComponent(appointmentId)}`,
  );
  if (!belongsTo(row, businessId, customerId) || row.id !== appointmentId)
    throw new Error("Customer appointment scope mismatch");
  return row;
}

export function customerPaymentAmount({
  amountMinor,
  currency,
  minorUnit,
}: Pick<CustomerPayment, "amountMinor" | "currency" | "minorUnit">) {
  if (!/^\d+$/.test(amountMinor) || !/^[A-Z]{3}$/.test(currency))
    return "Tutar alınamadı";
  if (
    minorUnit === null ||
    !Number.isInteger(minorUnit) ||
    minorUnit < 0 ||
    minorUnit > 6
  )
    return `${amountMinor} ${currency} (alt birim)`;
  if (minorUnit === 0) return `${amountMinor} ${currency}`;
  const digits = amountMinor.padStart(minorUnit + 1, "0");
  return `${digits.slice(0, -minorUnit)},${digits.slice(-minorUnit)} ${currency}`;
}
export async function readAppointmentCustomers(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  search: string,
) {
  const path = `/businesses/${encodeURIComponent(businessId)}/appointments`;
  const rows = await api.request<BusinessBooking[]>(path);
  const query = search.toLocaleLowerCase("tr-TR");
  const customers = new Map<
    string,
    { id: string; email: string; appointments: MvpBooking[] }
  >();
  for (const item of rows) {
    const email = businessBookingEmail(item, businessId);
    const id = item.customer?.id;
    if (
      !id ||
      !email ||
      item.businessCustomerId ||
      !email.toLocaleLowerCase("tr-TR").includes(query)
    )
      continue;
    const existing = customers.get(id);
    if (existing) {
      existing.appointments.push(item);
    } else {
      customers.set(id, { id, email, appointments: [item] });
    }
  }
  return { items: [...customers.values()], limited: rows.length >= 200 };
}

export async function readCustomerNotes(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
) {
  if (!resourceId(businessId) || !resourceId(customerId))
    throw new Error("Invalid customer note scope");
  const raw = await api.request<unknown>(
    customerPath(businessId, customerId) + "/notes",
  );
  if (!Array.isArray(raw)) throw new Error("Invalid customer notes");
  const notes = raw.map((v) => {
    const n = object(v);
    if (
      n.businessId !== businessId ||
      n.customerId !== customerId ||
      !resourceId(n.id) ||
      typeof n.content !== "string" ||
      n.content.length > 2000 ||
      typeof n.createdAt !== "string" ||
      !Number.isFinite(Date.parse(n.createdAt))
    )
      throw new Error("Customer note scope mismatch");
    const updatedAt =
      typeof n.updatedAt === "string" &&
      Number.isFinite(Date.parse(n.updatedAt))
        ? n.updatedAt
        : null;
    return { id: n.id, content: n.content, createdAt: n.createdAt, updatedAt };
  });
  if (new Set(notes.map((n) => n.id)).size !== notes.length)
    throw new Error("Duplicate customer note");
  return notes;
}

export async function reviseCustomerNote(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customerId: string,
  note: { id: string; content: string; updatedAt: string | null },
  draft: string,
) {
  const content = draft.trim();
  if (
    !resourceId(businessId) ||
    !resourceId(customerId) ||
    !resourceId(note.id) ||
    !note.updatedAt ||
    !Number.isFinite(Date.parse(note.updatedAt)) ||
    note.content.length > 2000 ||
    !content ||
    content.length > 2000 ||
    content === note.content
  )
    throw new Error("Invalid note revision");
  const r = object(
    await api.request<unknown>(
      customerPath(businessId, customerId) + "/notes/" + note.id + "/revision",
      "PATCH",
      {
        content,
        expectedContent: note.content,
        expectedUpdatedAt: note.updatedAt,
      },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.customerId !== customerId ||
    r.id !== note.id ||
    r.content !== content ||
    typeof r.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(r.updatedAt))
  )
    throw new Error("Note revision receipt mismatch");
  return { id: note.id, content, updatedAt: r.updatedAt };
}

export type CustomerNameEdit = { firstName: string; lastName: string };
export async function reviseCustomerName(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customer: BusinessCustomer,
  draft: CustomerNameEdit,
) {
  const revision = customer.updatedAt,
    firstName = draft.firstName.trim(),
    lastName = draft.lastName.trim();
  if (
    !resourceId(businessId) ||
    customer.businessId !== businessId ||
    !resourceId(customer.id) ||
    typeof revision !== "string" ||
    !Number.isFinite(Date.parse(revision)) ||
    new Date(revision).toISOString() !== revision ||
    !firstName ||
    !lastName ||
    firstName.length > 100 ||
    lastName.length > 100
  )
    throw new Error("Invalid customer name revision");
  const r = object(
    await api.request<unknown>(
      customerPath(businessId, customer.id) + "/name/revision",
      "PATCH",
      { firstName, lastName, expectedUpdatedAt: revision },
    ),
  );
  if (
    r.businessId !== businessId ||
    r.id !== customer.id ||
    r.firstName !== firstName ||
    r.lastName !== lastName ||
    typeof r.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(r.updatedAt)) ||
    Date.parse(r.updatedAt) <= Date.parse(revision)
  )
    throw new Error("Customer name receipt mismatch");
  return { id: customer.id };
}

export type NewCustomerDraft = {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
};
export type CrmCreateCommand =
  | {
      businessId: string;
      requestId: string;
      operation: "CUSTOMER";
      data: {
        firstName: string;
        lastName: string;
        phone?: string;
        email?: string;
      };
    }
  | {
      businessId: string;
      requestId: string;
      operation: "NOTE";
      customerId: string;
      data: { content: string };
    };
const crmRequestId = (v: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
    v,
  );
export function prepareCustomerCreate(
  businessId: string,
  requestId: string,
  draft: NewCustomerDraft,
): CrmCreateCommand {
  const firstName = draft.firstName.trim(),
    lastName = draft.lastName.trim(),
    phone = draft.phone.trim(),
    email = draft.email.trim();
  if (
    !resourceId(businessId) ||
    !crmRequestId(requestId) ||
    !firstName ||
    !lastName ||
    firstName.length > 100 ||
    lastName.length > 100 ||
    (!phone && !email) ||
    (phone && !/^\+?[0-9][0-9 ()-]{5,24}$/.test(phone)) ||
    (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)))
  )
    throw new Error("Invalid customer input");
  return {
    businessId,
    requestId,
    operation: "CUSTOMER",
    data: {
      firstName,
      lastName,
      ...(phone ? { phone } : {}),
      ...(email ? { email } : {}),
    },
  };
}
export function prepareNoteCreate(
  businessId: string,
  customerId: string,
  requestId: string,
  draft: string,
): CrmCreateCommand {
  const content = draft.trim();
  if (
    !resourceId(businessId) ||
    !resourceId(customerId) ||
    !crmRequestId(requestId) ||
    !content ||
    content.length > 2000
  )
    throw new Error("Invalid customer note");
  return {
    businessId,
    customerId,
    requestId,
    operation: "NOTE",
    data: { content },
  };
}
export async function postCrmCreate(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  command: CrmCreateCommand,
) {
  if (
    command.businessId !== businessId ||
    !resourceId(businessId) ||
    !crmRequestId(command.requestId)
  )
    throw new Error("CRM create scope mismatch");
  const path =
    command.operation === "CUSTOMER"
      ? "/businesses/" + businessId + "/customers/confirmed"
      : customerPath(businessId, command.customerId) + "/notes/confirmed";
  const r = object(
    await api.request<unknown>(path, "POST", {
      ...command.data,
      requestId: command.requestId,
    }),
  );
  if (
    r.businessId !== businessId ||
    r.requestId !== command.requestId ||
    r.operation !== command.operation ||
    !resourceId(r.resultId)
  )
    throw new Error("CRM create receipt mismatch");
  return { id: r.resultId };
}

export type CustomerContactEdit = {
  phone: string;
  email: string;
  alternateEmail: string;
};
export function prepareContactEdit(draft: CustomerContactEdit) {
  const raw = draft.phone.trim(),
    phone = raw
      ? (raw.startsWith("+") ? "+" : "") + raw.replace(/\D/g, "")
      : null;
  const email = draft.email.trim().toLowerCase() || null,
    alternateEmail = draft.alternateEmail.trim().toLowerCase() || null;
  if (
    (raw &&
      (!/^\+?[0-9][0-9 ()-]{5,24}$/.test(raw) ||
        !phone ||
        !/^\+?\d{6,25}$/.test(phone))) ||
    [email, alternateEmail].some(
      (v) =>
        v !== null && (v.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)),
    )
  )
    throw new Error("Invalid customer contact");
  return { phone, email, alternateEmail };
}
export async function reviseCustomerContact(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  customer: BusinessCustomer,
  draft: CustomerContactEdit,
) {
  const revision = customer.updatedAt,
    data = prepareContactEdit(draft);
  if (
    !resourceId(businessId) ||
    customer.businessId !== businessId ||
    !resourceId(customer.id) ||
    typeof revision !== "string" ||
    !Number.isFinite(Date.parse(revision)) ||
    new Date(revision).toISOString() !== revision
  )
    throw new Error("Invalid customer contact revision");
  const r = object(
    await api.request<unknown>(
      customerPath(businessId, customer.id) + "/contact/revision",
      "PATCH",
      { ...data, expectedUpdatedAt: revision },
    ),
  );
  if (
    r.id !== customer.id ||
    r.businessId !== businessId ||
    r.phone !== data.phone ||
    r.email !== data.email ||
    r.alternateEmail !== data.alternateEmail ||
    typeof r.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(r.updatedAt)) ||
    Date.parse(r.updatedAt) <= Date.parse(revision)
  )
    throw new Error("Customer contact receipt mismatch");
  return { id: customer.id };
}
