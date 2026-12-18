import type { MvpApiClient } from "../mvp-client.js";
import {
  object,
  openingCountReview,
  type CashSnapshot,
  resourceId,
  type CashCommand,
  type CashMovementCommand,
} from "./financial-cash.js";
type Api = Pick<MvpApiClient, "request">;
export type RecoveryCommand =
  | (Extract<CashCommand, { kind: "open" }> & { lastClosedId?: string | null })
  | Extract<CashCommand, { kind: "close" }>
  | ({ kind: "movement" } & Omit<CashMovementCommand, "requestId">);
const amount = (v: unknown): v is string =>
  typeof v === "string" && /^(0|[1-9]\d{0,17})$/.test(v);
export function parseRecoveryCommand(input: unknown): RecoveryCommand {
  const v = object(input),
    keys = Object.keys(v).sort().join(",");
  if (
    v.kind === "open" &&
    keys === "amountMinor,kind,lastClosedId" &&
    amount(v.amountMinor) &&
    (v.lastClosedId === null || resourceId(v.lastClosedId))
  )
    return {
      kind: "open",
      amountMinor: v.amountMinor,
      lastClosedId: v.lastClosedId,
    };
  if (v.kind === "open" && keys === "amountMinor,kind" && amount(v.amountMinor))
    return { kind: "open", amountMinor: v.amountMinor };
  if (
    v.kind === "close" &&
    keys === "countedMinor,kind,shiftId,varianceReason" &&
    resourceId(v.shiftId) &&
    amount(v.countedMinor) &&
    typeof v.varianceReason === "string" &&
    v.varianceReason === v.varianceReason.trim() &&
    v.varianceReason.length <= 500
  )
    return {
      kind: "close",
      shiftId: v.shiftId,
      countedMinor: v.countedMinor,
      varianceReason: v.varianceReason,
    };
  if (
    v.kind === "movement" &&
    keys === "amountMinor,direction,kind,reason,shiftId" &&
    resourceId(v.shiftId) &&
    (v.direction === "IN" || v.direction === "OUT") &&
    amount(v.amountMinor) &&
    v.amountMinor !== "0" &&
    typeof v.reason === "string" &&
    v.reason.trim() &&
    v.reason === v.reason.trim() &&
    v.reason.length <= 500
  )
    return {
      kind: "movement",
      shiftId: v.shiftId,
      direction: v.direction,
      amountMinor: v.amountMinor,
      reason: v.reason,
    };
  throw new Error("Invalid recovery command");
}
function path(businessId: string, actorId: string) {
  if (!resourceId(businessId) || !resourceId(actorId))
    throw new Error("Invalid recovery scope");
  return "/businesses/" + businessId + "/financial/cash-recovery";
}
export function parseRecovery(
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
    typeof r.status !== "string" ||
    !["PREPARED", "DISPATCHED", "COMPLETED", "CANCELLED"].includes(r.status) ||
    typeof r.createdAt !== "string" ||
    !Number.isFinite(Date.parse(r.createdAt))
  )
    throw new Error("Invalid recovery scope");
  return {
    id: r.id,
    requestId: r.requestId,
    command: parseRecoveryCommand(r.command),
    status: r.status as "PREPARED" | "DISPATCHED" | "COMPLETED" | "CANCELLED",
    createdAt: r.createdAt,
  };
}
export type Recovery = ReturnType<typeof parseRecovery>;
// Only undispatched preparations can be replaced. A dispatched operation
// must keep its original recovery path, including receipts from older clients.
export function reviewPreparedOpening(
  desk: CashSnapshot | null,
  operation: Recovery | null,
) {
  if (
    !operation ||
    operation.status !== "PREPARED" ||
    operation.command.kind !== "open"
  )
    return null;
  const { lastClosedId, amountMinor } = operation.command;
  if (
    !desk ||
    desk.current ||
    desk.currency !== "TRY" ||
    lastClosedId === undefined ||
    (desk.lastClosed?.id ?? null) !== lastClosedId
  ) {
    return {
      blocked: true,
      message:
        "Önceki kapanış doğrulanamadı. Gönderilmemiş açılışı iptal edin ve nakdi yeniden sayın.",
    };
  }
  const digits = amountMinor.padStart(3, "0");
  const message = openingCountReview(
    desk,
    digits.slice(0, -2) + "," + digits.slice(-2),
  );
  return {
    blocked: !message,
    message: message ?? "Açılış sayımı doğrulanamadı.",
  };
}
export async function readCashRecovery(
  api: Api,
  businessId: string,
  actorId: string,
) {
  const r = object(await api.request<unknown>(path(businessId, actorId)));
  if (r.businessId !== businessId || r.actorId !== actorId)
    throw new Error("Invalid recovery scope");
  if (!Array.isArray(r.completed) || r.completed.length > 10)
    throw new Error("Invalid recovery history");
  const completed = r.completed.map((v) =>
    parseRecovery(v, businessId, actorId),
  );
  if (
    completed.some((v) => v.status !== "COMPLETED") ||
    new Set(completed.map((v) => v.id)).size !== completed.length ||
    new Set(completed.map((v) => v.requestId)).size !== completed.length
  )
    throw new Error("Invalid completed history");
  const pending =
    r.operation === null
      ? null
      : parseRecovery(r.operation, businessId, actorId);
  if (
    pending &&
    ((pending.status !== "PREPARED" && pending.status !== "DISPATCHED") ||
      completed.some(
        (v) => v.id === pending.id || v.requestId === pending.requestId,
      ))
  )
    throw new Error("Invalid pending status");
  if (
    typeof r.blockedByOtherDomain !== "boolean" ||
    (pending && r.blockedByOtherDomain)
  )
    throw new Error("Invalid recovery domain");
  return { pending, completed, blockedByOtherDomain: r.blockedByOtherDomain };
}
export async function prepareRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  requestId: string,
  input: RecoveryCommand,
) {
  const command = parseRecoveryCommand(input);
  if (!resourceId(requestId)) throw new Error("Invalid recovery key");
  const row = parseRecovery(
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
  return row;
}
export async function executeRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  operation: Recovery,
) {
  if (
    !resourceId(operation.id) ||
    !resourceId(operation.requestId) ||
    (operation.status !== "PREPARED" && operation.status !== "DISPATCHED")
  )
    throw new Error("Invalid pending recovery");
  const command = parseRecoveryCommand(operation.command);
  const row = parseRecovery(
    await api.request<unknown>(
      path(businessId, actorId) + "/" + operation.id + "/execute",
      "POST",
    ),
    businessId,
    actorId,
  );
  if (
    row.id !== operation.id ||
    row.requestId !== operation.requestId ||
    JSON.stringify(row.command) !== JSON.stringify(command) ||
    row.status !== "COMPLETED"
  )
    throw new Error("Recovery completion mismatch");
}
export async function cancelRecovery(
  api: Api,
  businessId: string,
  actorId: string,
  operation: Recovery,
) {
  if (operation.status !== "PREPARED" || !resourceId(operation.id))
    throw new Error("Only undispatched operations may be cancelled");
  const row = object(
    await api.request<unknown>(
      path(businessId, actorId) + "/" + operation.id + "/cancel",
      "POST",
    ),
  );
  if (
    row.businessId !== businessId ||
    row.actorId !== actorId ||
    row.id !== operation.id ||
    row.status !== "CANCELLED"
  )
    throw new Error("Recovery cancellation mismatch");
}
