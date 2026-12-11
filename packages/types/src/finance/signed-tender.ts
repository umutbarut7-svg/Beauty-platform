import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "./financial-cash.js";
import { validDay } from "./daily-close.js";
export const evidenceFields = [
  "version",
  "evidenceId",
  "signerId",
  "businessId",
  "method",
  "currency",
  "start",
  "end",
  "issuedAt",
  "coverage",
  "basis",
  "collectedMinor",
  "refundedMinor",
  "signature",
] as const;
type Api = Pick<MvpApiClient, "request">;
type Scope = { day: string; method: "POS" | "BANK_TRANSFER" };
const unsigned = (v: unknown): v is string =>
  typeof v === "string" && /^(0|[1-9][0-9]{0,24})$/.test(v);
const date = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length === 24 &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
const path = (b: string) => {
  if (!resourceId(b)) throw new Error("Invalid business");
  return "/businesses/" + b + "/financial/signed-tender";
};
export async function signedTenderAvailable(api: Api, b: string) {
  const r = object(await api.request<unknown>(path(b)));
  if (r.businessId !== b || typeof r.enabled !== "boolean")
    throw new Error("Invalid availability receipt");
  return r.enabled;
}
export function parseComparison(
  raw: unknown,
  b: string,
  scope: Scope,
  expectedEvidenceId: string,
) {
  const r = object(raw);
  if (
    r.businessId !== b ||
    r.day !== scope.day ||
    r.method !== scope.method ||
    r.currency !== "TRY" ||
    r.evidenceId !== expectedEvidenceId ||
    !resourceId(r.signerId) ||
    r.provenance !== "CONFIGURED_SIGNER_SIGNATURE_VERIFIED" ||
    r.transactionLevelVerified !== false ||
    r.persisted !== false ||
    typeof r.timezone !== "string" ||
    !r.timezone ||
    !date(r.start) ||
    !date(r.end) ||
    !date(r.issuedAt) ||
    !date(r.comparedAt) ||
    Date.parse(r.start) >= Date.parse(r.end) ||
    Date.parse(r.issuedAt) < Date.parse(r.end) ||
    Date.parse(r.issuedAt) > Date.parse(r.comparedAt) ||
    !unsigned(r.ledgerCollectedMinor) ||
    !unsigned(r.ledgerRefundedMinor) ||
    !unsigned(r.observedCollectedMinor) ||
    !unsigned(r.observedRefundedMinor) ||
    !["COMPLETE", "PARTIAL", "UNKNOWN"].includes(String(r.coverage)) ||
    !["GROSS_TRANSACTIONS", "NET_SETTLEMENT", "UNKNOWN"].includes(
      String(r.basis),
    )
  )
    throw new Error("Invalid comparison receipt");
  new Intl.DateTimeFormat("tr-TR", { timeZone: r.timezone });
  const sufficient =
    r.coverage === "COMPLETE" && r.basis === "GROSS_TRANSACTIONS";
  const c = BigInt(r.observedCollectedMinor) - BigInt(r.ledgerCollectedMinor),
    f = BigInt(r.observedRefundedMinor) - BigInt(r.ledgerRefundedMinor);
  const status = !sufficient
    ? "INSUFFICIENT_EVIDENCE"
    : c === 0n && f === 0n
      ? "TOTALS_MATCH"
      : "REVIEW_REQUIRED";
  const variances: [string | null, string | null, string | null] = sufficient
    ? [c.toString(), f.toString(), (c - f).toString()]
    : [null, null, null];
  if (
    r.status !== status ||
    r.collectionVarianceMinor !== variances[0] ||
    r.refundVarianceMinor !== variances[1] ||
    r.netVarianceMinor !== variances[2]
  )
    throw new Error("Inconsistent comparison");
  return {
    status,
    timezone: r.timezone,
    signerId: r.signerId,
    evidenceId: expectedEvidenceId,
    issuedAt: r.issuedAt,
    comparedAt: r.comparedAt,
    ledgerCollectedMinor: r.ledgerCollectedMinor,
    ledgerRefundedMinor: r.ledgerRefundedMinor,
    observedCollectedMinor: r.observedCollectedMinor,
    observedRefundedMinor: r.observedRefundedMinor,
    collectionVarianceMinor: variances[0],
    refundVarianceMinor: variances[1],
    netVarianceMinor: variances[2],
  };
}
export async function compareSignedTender(
  api: Api,
  b: string,
  scope: Scope,
  json: string,
) {
  if (
    !validDay(scope.day) ||
    !["POS", "BANK_TRANSFER"].includes(scope.method) ||
    json.length > 4096
  )
    throw new Error("Invalid comparison input");
  const evidence = object(JSON.parse(json));
  if (
    Object.keys(evidence).length !== evidenceFields.length ||
    evidenceFields.some(
      (field) =>
        !Object.prototype.hasOwnProperty.call(evidence, field) ||
        typeof evidence[field] !== "string",
    )
  )
    throw new Error("Invalid evidence fields");
  if (
    !resourceId(evidence.evidenceId) ||
    evidence.businessId !== b ||
    evidence.method !== scope.method
  )
    throw new Error("Evidence scope mismatch");
  return parseComparison(
    await api.request<unknown>(path(b) + "/compare", "POST", {
      ...scope,
      evidence,
    }),
    b,
    scope,
    evidence.evidenceId,
  );
}
