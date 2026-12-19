import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "./financial-cash.js";
import { METHODS, type CollectionCommand } from "./appointment-collection.js";
import {
  discountedUnit,
  parseSaleTicket,
  validateSelections,
  type TicketDraft,
  type ProductSelection,
} from "./sales-ticket.js";
import type { ReturnCommand } from "./ticket-return.js";
import type { StaffCommand } from "./staff-finance.js";
type Api = Pick<MvpApiClient, "request">;
export type StaffRecoveryCommand =
  | { kind: "staff-commission"; staffId: string; appointmentId: string }
  | { kind: "staff-rate"; staffId: string; basisPoints: number; reason: string }
  | {
      kind: "staff-bonus";
      staffId: string;
      amountMinor: string;
      reason: string;
    }
  | {
      kind: "staff-payment";
      staffId: string;
      earningId: string;
      amountMinor: string;
      method: "CASH" | "BANK_TRANSFER";
      reference: string;
    };
export type SalesCommand =
  | StaffRecoveryCommand
  | {
      kind: "collection";
      saleId: string;
      retail: boolean;
      method: CollectionCommand["method"];
      amountMinor: string;
    }
  | {
      kind: "ticket";
      discountPercent?: number;
      appointmentId: string | null;
      businessCustomerId: string | null;
      products: ProductSelection[];
    }
  | {
      kind: "return";
      ticketId: string;
      position: number;
      quantity: number;
      restock: boolean;
      reason: string;
      waivedMinor: string;
      allocations: ReturnCommand["allocations"];
    };
const amount = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9]\d{0,17}$/.test(v);
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const keys = (v: Record<string, unknown>, s: string) =>
  Object.keys(v).sort().join(",") === s;
export function parseSalesCommand(input: unknown): SalesCommand {
  const v = object(input);
  const reason = (value: unknown): value is string =>
    typeof value === "string" &&
    !!value.trim() &&
    value === value.trim() &&
    value.length <= 500;
  if (
    v.kind === "staff-commission" &&
    keys(v, "appointmentId,kind,staffId") &&
    resourceId(v.staffId) &&
    resourceId(v.appointmentId)
  )
    return { kind: v.kind, staffId: v.staffId, appointmentId: v.appointmentId };
  if (
    v.kind === "staff-rate" &&
    keys(v, "basisPoints,kind,reason,staffId") &&
    resourceId(v.staffId) &&
    int(v.basisPoints, 0, 10000) &&
    reason(v.reason)
  )
    return {
      kind: v.kind,
      staffId: v.staffId,
      basisPoints: v.basisPoints,
      reason: v.reason,
    };
  if (
    v.kind === "staff-bonus" &&
    keys(v, "amountMinor,kind,reason,staffId") &&
    resourceId(v.staffId) &&
    amount(v.amountMinor) &&
    reason(v.reason)
  )
    return {
      kind: v.kind,
      staffId: v.staffId,
      amountMinor: v.amountMinor,
      reason: v.reason,
    };
  if (
    v.kind === "staff-payment" &&
    keys(v, "amountMinor,earningId,kind,method,reference,staffId") &&
    resourceId(v.staffId) &&
    resourceId(v.earningId) &&
    amount(v.amountMinor) &&
    (v.method === "CASH" || v.method === "BANK_TRANSFER") &&
    typeof v.reference === "string" &&
    !!v.reference.trim() &&
    v.reference === v.reference.trim().toUpperCase() &&
    v.reference.length <= 128
  )
    return {
      kind: v.kind,
      staffId: v.staffId,
      earningId: v.earningId,
      amountMinor: v.amountMinor,
      method: v.method,
      reference: v.reference,
    };
  if (
    v.kind === "collection" &&
    keys(v, "amountMinor,kind,method,retail,saleId") &&
    resourceId(v.saleId) &&
    typeof v.retail === "boolean" &&
    METHODS.some((m) => m === v.method) &&
    amount(v.amountMinor)
  )
    return {
      kind: "collection",
      saleId: v.saleId,
      retail: v.retail,
      method: v.method as CollectionCommand["method"],
      amountMinor: v.amountMinor,
    };
  if (
    v.kind === "ticket" &&
    (keys(v, "appointmentId,businessCustomerId,kind,products") ||
      (keys(
        v,
        "appointmentId,businessCustomerId,discountPercent,kind,products",
      ) &&
        int(v.discountPercent, 1, 99))) &&
    (v.appointmentId === null || resourceId(v.appointmentId)) &&
    (v.businessCustomerId === null ||
      (v.appointmentId === null && resourceId(v.businessCustomerId))) &&
    Array.isArray(v.products) &&
    v.products.length <= 20
  ) {
    const products = v.products.map((raw: unknown) => {
      const p = object(raw);
      if (
        !keys(
          p,
          "expectedRevision,expectedUnitAmountMinor,productId,quantity",
        ) ||
        !resourceId(p.productId) ||
        !int(p.quantity, 1, 1000) ||
        !int(p.expectedRevision, 0, 2147483647) ||
        !amount(p.expectedUnitAmountMinor)
      )
        throw new Error("Invalid ticket quote");
      return {
        productId: p.productId,
        quantity: p.quantity,
        expectedRevision: p.expectedRevision,
        expectedUnitAmountMinor: p.expectedUnitAmountMinor,
      };
    });
    validateSelections(products, v.appointmentId === null);
    return {
      kind: "ticket",
      appointmentId: v.appointmentId,
      ...(typeof v.discountPercent === "number"
        ? { discountPercent: v.discountPercent }
        : {}),
      businessCustomerId: v.businessCustomerId,
      products,
    };
  }
  if (
    v.kind === "return" &&
    keys(
      v,
      "allocations,kind,position,quantity,reason,restock,ticketId,waivedMinor",
    ) &&
    resourceId(v.ticketId) &&
    int(v.position, 1, 24) &&
    int(v.quantity, 1, 1000) &&
    typeof v.restock === "boolean" &&
    typeof v.reason === "string" &&
    v.reason.trim() &&
    v.reason === v.reason.trim() &&
    v.reason.length <= 500 &&
    (v.waivedMinor === "0" || amount(v.waivedMinor)) &&
    Array.isArray(v.allocations) &&
    v.allocations.length <= 20
  ) {
    const allocations = v.allocations.map((raw: unknown) => {
      const p = object(raw);
      if (
        !keys(p, "amountMinor,originalEntryId") ||
        !resourceId(p.originalEntryId) ||
        !amount(p.amountMinor)
      )
        throw new Error("Invalid allocation");
      return { originalEntryId: p.originalEntryId, amountMinor: p.amountMinor };
    });
    if (
      new Set(allocations.map((p) => p.originalEntryId)).size !==
      allocations.length
    )
      throw new Error("Duplicate allocation");
    return {
      kind: "return",
      ticketId: v.ticketId,
      position: v.position,
      quantity: v.quantity,
      restock: v.restock,
      reason: v.reason,
      waivedMinor: v.waivedMinor,
      allocations,
    };
  }
  throw new Error("Invalid sales command");
}
function path(businessId: string, actorId: string) {
  if (!resourceId(businessId) || !resourceId(actorId))
    throw new Error("Invalid sales recovery scope");
  return "/businesses/" + businessId + "/financial/sales-recovery";
}
export function parseSalesRecovery(
  input: unknown,
  businessId: string,
  actorId: string,
) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    r.actorId !== actorId ||
    !resourceId(r.id) ||
    !resourceId(r.requestId) ||
    !["PREPARED", "DISPATCHED", "COMPLETED", "CANCELLED"].includes(
      String(r.status),
    ) ||
    (r.status === "COMPLETED"
      ? !resourceId(r.resultId)
      : r.resultId !== null) ||
    typeof r.createdAt !== "string" ||
    !Number.isFinite(Date.parse(r.createdAt))
  )
    throw new Error("Invalid sales recovery receipt");
  return {
    id: r.id,
    requestId: r.requestId,
    command: parseSalesCommand(r.command),
    status: r.status as "PREPARED" | "DISPATCHED" | "COMPLETED" | "CANCELLED",
    resultId: r.resultId as string | null,
    createdAt: r.createdAt,
  };
}
export type SalesRecovery = ReturnType<typeof parseSalesRecovery>;
export async function readSalesRecovery(
  api: Api,
  businessId: string,
  actorId: string,
) {
  const r = object(await api.request<unknown>(path(businessId, actorId)));
  if (
    r.businessId !== businessId ||
    r.actorId !== actorId ||
    typeof r.blockedByOtherDomain !== "boolean" ||
    !Array.isArray(r.completed) ||
    r.completed.length > 10
  )
    throw new Error("Invalid sales recovery journal");
  const pending =
    r.operation === null
      ? null
      : parseSalesRecovery(r.operation, businessId, actorId);
  const completed = r.completed.map((v) =>
    parseSalesRecovery(v, businessId, actorId),
  );
  if (
    (pending &&
      (!["PREPARED", "DISPATCHED"].includes(pending.status) ||
        r.blockedByOtherDomain ||
        completed.some((v) => v.id === pending.id))) ||
    completed.some((v) => v.status !== "COMPLETED") ||
    new Set(completed.map((v) => v.id)).size !== completed.length
  )
    throw new Error("Invalid recovery status");
  return { pending, completed, blockedByOtherDomain: r.blockedByOtherDomain };
}
export async function resumeSalesRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  row: SalesRecovery,
) {
  if (!resourceId(row.id) || !["PREPARED", "DISPATCHED"].includes(row.status))
    throw new Error("Invalid pending operation");
  const result = parseSalesRecovery(
    await api.request<unknown>(
      path(businessId, actorId) + "/" + row.id + "/execute",
      "POST",
    ),
    businessId,
    actorId,
  );
  if (
    result.id !== row.id ||
    result.requestId !== row.requestId ||
    JSON.stringify(result.command) !== JSON.stringify(row.command) ||
    result.status !== "COMPLETED" ||
    !result.resultId
  )
    throw new Error("Recovery completion mismatch");
  return result;
}
export async function cancelSalesRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  row: SalesRecovery,
) {
  if (row.status !== "PREPARED" || !resourceId(row.id))
    throw new Error("Only undispatched operations can be cancelled");
  const r = object(
    await api.request<unknown>(
      path(businessId, actorId) + "/" + row.id + "/cancel",
      "POST",
    ),
  );
  if (
    r.id !== row.id ||
    r.businessId !== businessId ||
    r.actorId !== actorId ||
    r.status !== "CANCELLED"
  )
    throw new Error("Recovery cancellation mismatch");
}
export async function submitSalesRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  requestId: string,
  input: SalesCommand,
) {
  const command = parseSalesCommand(input);
  if (!resourceId(requestId)) throw new Error("Invalid recovery request key");
  const journal = await readSalesRecovery(api, businessId, actorId);
  if (
    journal.blockedByOtherDomain ||
    (journal.pending && journal.pending.requestId !== requestId)
  )
    throw new Error("Önce bekleyen finansal işlemi çözün.");
  const row = parseSalesRecovery(
    await api.request<unknown>(path(businessId, actorId), "POST", {
      requestId,
      command,
    }),
    businessId,
    actorId,
  );
  if (
    row.requestId !== requestId ||
    JSON.stringify(row.command) !== JSON.stringify(command) ||
    row.status === "CANCELLED"
  )
    throw new Error("Recovery preparation mismatch");
  return row.status === "COMPLETED"
    ? row
    : resumeSalesRecovery(api, businessId, actorId, row);
}
export async function createRecoveredTicket(
  api: Api,
  businessId: string,
  actorId: string,
  appointmentId: string | null,
  draft: TicketDraft,
) {
  const operation = await submitSalesRecovery(
    api,
    businessId,
    actorId,
    draft.requestId,
    {
      kind: "ticket",
      appointmentId,
      businessCustomerId: draft.businessCustomerId ?? null,
      products: draft.products,
      ...(draft.discountPercent !== undefined
        ? { discountPercent: draft.discountPercent }
        : {}),
    },
  );
  if (!operation.resultId) throw new Error("Missing recovered ticket ID");
  const root = "/businesses/" + businessId + "/financial/";
  const wrapper = object(
    await api.request<unknown>(
      root +
        (appointmentId
          ? "appointments/" + appointmentId + "/ticket"
          : "retail-tickets/" + operation.resultId),
    ),
  );
  const ticket = parseSaleTicket(wrapper.ticket, businessId, appointmentId);
  const raw = object(wrapper.ticket),
    products = ticket.lines.filter((l) => l.kind === "PRODUCT");
  if (
    ticket.discountPercent !== draft.discountPercent ||
    ticket.id !== operation.resultId ||
    (!appointmentId &&
      (raw.retailRequestId !== "sales-" + operation.id ||
        (raw.businessCustomerId ?? null) !==
          (draft.businessCustomerId ?? null))) ||
    products.length !== draft.products.length ||
    draft.products.some(
      (p) =>
        !products.some(
          (l) =>
            l.referenceId === p.productId &&
            l.quantity === p.quantity &&
            l.unitAmountMinor ===
              discountedUnit(p.expectedUnitAmountMinor, draft.discountPercent),
        ),
    )
  )
    throw new Error("Recovered ticket receipt mismatch");
  return ticket;
}

export async function submitStaffRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  staffId: string,
  requestId: string,
  command: StaffCommand,
) {
  const input: StaffRecoveryCommand =
    command.kind === "commission"
      ? {
          kind: "staff-commission",
          staffId,
          appointmentId: command.appointmentId,
        }
      : command.kind === "rate"
        ? {
            kind: "staff-rate",
            staffId,
            basisPoints: command.basisPoints,
            reason: command.reason,
          }
        : command.kind === "bonus"
          ? {
              kind: "staff-bonus",
              staffId,
              amountMinor: command.amountMinor,
              reason: command.reason,
            }
          : {
              kind: "staff-payment",
              staffId,
              earningId: command.earningId,
              amountMinor: command.amountMinor,
              method: command.method,
              reference: command.reference,
            };
  if ("requestId" in command && command.requestId !== requestId)
    throw new Error("Staff request key mismatch");
  const result = await submitSalesRecovery(
    api,
    businessId,
    actorId,
    requestId,
    input,
  );
  if (command.kind === "payment" && result.resultId !== command.earningId)
    throw new Error("Staff payment result mismatch");
  return result;
}
