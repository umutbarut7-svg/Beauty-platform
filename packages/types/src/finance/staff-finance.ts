import type { MvpApiClient } from "../mvp-client.js";
import {
  object,
  minor,
  resourceId,
  currencyCode,
  tryMinor,
} from "./financial-cash.js";
type Api = Pick<MvpApiClient, "request">;
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const count = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < 0)
    throw new Error("Invalid staff count");
  return v;
};
const rate = (v: unknown) => {
  const n = count(v);
  if (n > 10000) throw new Error("Invalid commission rate");
  return n;
};
const text = (v: unknown, max = 500): string => {
  if (typeof v !== "string" || !v.trim() || v.length > max)
    throw new Error("Invalid staff text");
  return v;
};
const path = (businessId: string, staffId?: string) => {
  if (
    !resourceId(businessId) ||
    (staffId !== undefined && !resourceId(staffId))
  )
    throw new Error("Invalid staff scope");
  return (
    "/businesses/" +
    businessId +
    "/financial/staff-performance" +
    (staffId ? "/" + staffId : "")
  );
};
const monthPattern = /^\d{4}-(?:0[1-9]|1[0-2])$/;
export function parseStaffReport(
  input: unknown,
  businessId: string,
  month?: string,
) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    typeof r.month !== "string" ||
    !monthPattern.test(r.month) ||
    (month && month !== r.month) ||
    typeof r.canManage !== "boolean" ||
    !Array.isArray(r.rows)
  )
    throw new Error("Invalid staff report");
  const ids = new Set<string>();
  const rows = r.rows.map((value: unknown) => {
    const s = object(value);
    if (
      !resourceId(s.staffId) ||
      ids.has(s.staffId) ||
      typeof s.isActive !== "boolean" ||
      !Array.isArray(s.posted) ||
      !Array.isArray(s.totals)
    )
      throw new Error("Invalid staff row");
    ids.add(s.staffId);
    const current = s.currentRate === null ? null : object(s.currentRate);
    if (
      current &&
      (current.businessId !== businessId ||
        current.staffId !== s.staffId ||
        !date(current.effectiveAt))
    )
      throw new Error("Invalid staff rate scope");
    const posted = s.posted.map((value: unknown) => {
      const p = object(value);
      if (p.staffId !== s.staffId)
        throw new Error("Invalid staff financial scope");
      return {
        currency: currencyCode(p.currency),
        accruedMinor: minor(p.accruedMinor),
        paidMinor: minor(p.paidMinor),
        unpaidMinor: minor(p.unpaidMinor),
        productMinor: minor(p.productMinor),
      };
    });
    const totals = s.totals.map((value: unknown) => {
      const p = object(value);
      return {
        currency: currencyCode(p.currency),
        completedServiceMinor: minor(p.completedServiceMinor),
        commissionPreviewMinor: minor(p.commissionPreviewMinor),
        withoutRate: count(p.withoutRate),
      };
    });
    if (
      new Set(posted.map((p) => p.currency)).size !== posted.length ||
      new Set(totals.map((p) => p.currency)).size !== totals.length
    )
      throw new Error("Duplicate staff currency");
    return {
      staffId: s.staffId,
      name: text(s.name),
      isActive: s.isActive,
      scheduled: count(s.scheduled),
      completed: count(s.completed),
      cancelled: count(s.cancelled),
      noShow: count(s.noShow),
      currentRate: current ? rate(current.basisPoints) : null,
      posted,
      totals,
    };
  });
  return {
    month: r.month,
    timezone: text(r.timezone, 100),
    canManage: r.canManage,
    rows,
  };
}
export type StaffReport = ReturnType<typeof parseStaffReport>;
export async function readStaffReport(
  api: Api,
  businessId: string,
  month?: string,
) {
  if (month && !monthPattern.test(month))
    throw new Error("Ayı YYYY-AA biçiminde yazın.");
  return parseStaffReport(
    await api.request<unknown>(
      path(businessId) + (month ? "?month=" + month : ""),
    ),
    businessId,
    month,
  );
}
export function parseEarning(
  value: unknown,
  businessId: string,
  staffId: string,
) {
  const e = object(value);
  if (
    !resourceId(e.id) ||
    e.businessId !== businessId ||
    e.staffId !== staffId ||
    !(e.appointmentId === null || resourceId(e.appointmentId)) ||
    !date(e.createdAt)
  )
    throw new Error("Invalid earning scope");
  const p = e.payment === null ? null : object(e.payment);
  if (
    p &&
    ((p.method !== "CASH" && p.method !== "BANK_TRANSFER") ||
      !date(p.createdAt) ||
      !resourceId(p.actorId) ||
      (p.method === "CASH" ? !resourceId(p.drawerId) : p.drawerId !== null))
  )
    throw new Error("Invalid staff payment evidence");
  const amountMinor = minor(e.amountMinor);
  if (BigInt(amountMinor) <= 0n) throw new Error("Invalid earning amount");
  return {
    id: e.id,
    appointmentId: e.appointmentId,
    amountMinor,
    currency: currencyCode(e.currency),
    reason: text(e.reason),
    createdAt: e.createdAt,
    payment: p
      ? {
          method: p.method as "CASH" | "BANK_TRANSFER",
          reference: text(p.reference, 128),
          actorId: p.actorId as string,
        }
      : null,
  };
}
export type Earning = ReturnType<typeof parseEarning>;
export async function readEarnings(
  api: Api,
  businessId: string,
  staffId: string,
  after?: string,
) {
  if (after !== undefined && !resourceId(after))
    throw new Error("Invalid earnings cursor");
  const r = object(
    await api.request<unknown>(
      path(businessId, staffId) +
        "/earnings" +
        (after ? "?after=" + after : ""),
    ),
  );
  if (
    r.businessId !== businessId ||
    r.staffId !== staffId ||
    !Array.isArray(r.items) ||
    r.items.length > 20 ||
    !Array.isArray(r.candidates) ||
    r.candidates.length > 20 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Invalid earnings page");
  const items = r.items.map((v) => parseEarning(v, businessId, staffId));
  const candidates = r.candidates.map((value: unknown) => {
    const c = object(value);
    if (!resourceId(c.id) || !date(c.completedAt))
      throw new Error("Invalid commission candidate");
    return { id: c.id, label: text(c.label), completedAt: c.completedAt };
  });
  if (
    new Set(items.map((e) => e.id)).size !== items.length ||
    items.some((e) => e.id === after) ||
    new Set(candidates.map((c) => c.id)).size !== candidates.length ||
    (r.nextCursor !== null &&
      (items.length !== 20 || items.at(-1)?.id !== r.nextCursor))
  )
    throw new Error("Invalid earnings cursor");
  return {
    currency: currencyCode(r.currency),
    items,
    candidates,
    nextCursor: r.nextCursor,
  };
}
export type StaffCommand =
  | { kind: "commission"; appointmentId: string }
  | { kind: "rate"; basisPoints: number; reason: string; requestId: string }
  | { kind: "bonus"; amountMinor: string; reason: string; requestId: string }
  | {
      kind: "payment";
      earningId: string;
      amountMinor: string;
      method: "CASH" | "BANK_TRANSFER";
      reference: string;
    };
export async function writeStaffCommand(
  api: Api,
  businessId: string,
  staffId: string,
  actorId: string,
  command: StaffCommand,
) {
  const root = path(businessId, staffId);
  if (!resourceId(actorId)) throw new Error("Invalid operator");
  if (command.kind === "rate") {
    rate(command.basisPoints);
    text(command.reason);
    if (!resourceId(command.requestId)) throw new Error("Invalid rate request");
    const { kind, ...body } = command;
    void kind;
    const r = object(
      await api.request<unknown>(root + "/commission-rate", "POST", body),
    );
    if (
      r.businessId !== businessId ||
      r.staffId !== staffId ||
      r.actorId !== actorId ||
      r.requestId !== command.requestId ||
      r.basisPoints !== command.basisPoints ||
      r.reason !== command.reason ||
      !date(r.effectiveAt)
    )
      throw new Error("Commission rate receipt mismatch");
    return;
  }
  let endpoint: string, body: unknown;
  if (command.kind === "commission") {
    if (!resourceId(command.appointmentId))
      throw new Error("Invalid appointment");
    endpoint = "/commission/" + command.appointmentId;
    body = undefined;
  } else if (command.kind === "bonus") {
    if (
      !resourceId(command.requestId) ||
      !/^[1-9]\d{0,17}$/.test(command.amountMinor)
    )
      throw new Error("Invalid bonus");
    endpoint = "/bonus";
    body = {
      amountMinor: command.amountMinor,
      currency: "TRY",
      reason: text(command.reason),
      requestId: command.requestId,
    };
  } else {
    if (
      !resourceId(command.earningId) ||
      !/^[1-9]\d{0,17}$/.test(command.amountMinor) ||
      !["CASH", "BANK_TRANSFER"].includes(command.method)
    )
      throw new Error("Invalid payment");
    const reference = text(command.reference, 128);
    if (reference !== reference.trim().toUpperCase())
      throw new Error("Invalid payment reference");
    endpoint = "/" + command.earningId + "/payment";
    body = { method: command.method, reference };
  }
  const r = parseEarning(
    await api.request<unknown>(root + "/earnings" + endpoint, "POST", body),
    businessId,
    staffId,
  );
  if (
    command.kind === "commission" &&
    r.appointmentId !== command.appointmentId
  )
    throw new Error("Commission receipt mismatch");
  if (
    command.kind === "bonus" &&
    (r.appointmentId !== null ||
      r.currency !== "TRY" ||
      r.amountMinor !== command.amountMinor ||
      r.reason !== command.reason)
  )
    throw new Error("Bonus receipt mismatch");
  if (
    command.kind === "payment" &&
    (r.id !== command.earningId ||
      r.currency !== "TRY" ||
      r.amountMinor !== command.amountMinor ||
      r.payment?.method !== command.method ||
      r.payment.reference !== command.reference ||
      r.payment.actorId !== actorId)
  )
    throw new Error("Payment receipt mismatch");
}

export type StaffFinanceInput =
  | { kind: "commission"; appointmentId: string }
  | { kind: "rate"; percent: string; reason: string }
  | { kind: "bonus"; amount: string; reason: string }
  | {
      kind: "payment";
      earningId: string;
      method: "CASH" | "BANK_TRANSFER";
      reference: string;
    };
export function prepareStaffFinance(
  report: StaffReport,
  staffId: string,
  history: Awaited<ReturnType<typeof readEarnings>>,
  input: StaffFinanceInput,
) {
  const staff = report.rows.find((r) => r.staffId === staffId);
  if (
    !report.canManage ||
    !resourceId(staffId) ||
    !staff ||
    history.currency !== "TRY"
  )
    throw new Error(
      "Personel finans işlemi yetkisi veya para birimi geçersiz.",
    );
  if (input.kind === "commission") {
    if (
      !history.candidates.some((c) => c.id === input.appointmentId) ||
      !resourceId(input.appointmentId)
    )
      throw new Error("Güncel komisyon adayını seçin.");
    return {
      kind: "staff-commission" as const,
      staffId,
      appointmentId: input.appointmentId,
    };
  }
  if (input.kind === "payment") {
    const earning = history.items.find((e) => e.id === input.earningId);
    const reference = input.reference.trim().toUpperCase();
    if (
      !earning ||
      earning.payment ||
      earning.currency !== "TRY" ||
      !resourceId(earning.id) ||
      !/^[1-9]\d{0,17}$/.test(earning.amountMinor) ||
      !reference ||
      reference.length > 128 ||
      !(input.method === "CASH" || input.method === "BANK_TRANSFER")
    )
      throw new Error("Ödenmemiş hakedişi ve ödeme referansını kontrol edin.");
    return {
      kind: "staff-payment" as const,
      staffId,
      earningId: earning.id,
      amountMinor: earning.amountMinor,
      method: input.method,
      reference,
    };
  }
  const reason = input.reason.trim();
  if (!staff.isActive || !reason || reason.length > 500)
    throw new Error("Aktif personel ve işlem nedeni gerekli.");
  if (input.kind === "rate") {
    const points = BigInt(tryMinor(input.percent));
    if (points > 10000n)
      throw new Error("Komisyon oranı %0–100 arasında olmalıdır.");
    return {
      kind: "staff-rate" as const,
      staffId,
      basisPoints: Number(points),
      reason,
    };
  }
  return {
    kind: "staff-bonus" as const,
    staffId,
    amountMinor: tryMinor(input.amount, true),
    reason,
  };
}
