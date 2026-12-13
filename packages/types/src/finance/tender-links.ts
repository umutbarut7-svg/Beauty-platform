import type { MvpApiClient } from "../mvp-client.js";
import { object, resourceId } from "./financial-cash.js";
import { validDay } from "./daily-close.js";
type Api = Pick<MvpApiClient, "request">;
export type Scope = { day: string; method: "POS" | "BANK_TRANSFER" };
export type LinkInput = Scope & {
  requestId: string;
  ledgerEntryId: string;
  sourceAlias: string;
  reference: string;
  type: "CHARGE" | "REFUND";
  amountMinor: string;
};
const provenance = "OPERATOR_ATTESTED_UNVERIFIED";
const amount = (v: unknown): v is string =>
  typeof v === "string" && /^[1-9]\d{0,17}$/.test(v);
const token = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Z0-9_-]{3,64}$/.test(v);
const date = (v: unknown): v is string =>
  typeof v === "string" && Number.isFinite(Date.parse(v));
const path = (businessId: string) => {
  if (!resourceId(businessId)) throw new Error("Invalid statement scope");
  return "/businesses/" + businessId + "/financial/tender-links";
};
function checkScope(scope: Scope) {
  if (!validDay(scope.day) || !["POS", "BANK_TRANSFER"].includes(scope.method))
    throw new Error("Ekstre tarihini ve yöntemini kontrol edin.");
}
export function parseLink(input: unknown, businessId: string) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    !resourceId(r.id) ||
    !resourceId(r.ledgerEntryId) ||
    !resourceId(r.requestId) ||
    r.provenance !== provenance ||
    r.currency !== "TRY" ||
    !validDay(r.day) ||
    typeof r.timezone !== "string" ||
    !r.timezone ||
    (r.method !== "POS" && r.method !== "BANK_TRANSFER") ||
    (r.type !== "CHARGE" && r.type !== "REFUND") ||
    !amount(r.amountMinor) ||
    !date(r.createdAt) ||
    (r.status === "ACTIVE"
      ? r.revokedAt !== null
      : r.status !== "REVOKED" || !date(r.revokedAt))
  )
    throw new Error("Invalid manual link");
  return {
    id: r.id,
    ledgerEntryId: r.ledgerEntryId,
    requestId: r.requestId,
    day: r.day,
    timezone: r.timezone,
    method: r.method,
    type: r.type,
    amountMinor: r.amountMinor,
    status: r.status as "ACTIVE" | "REVOKED",
  };
}
export type TenderLink = ReturnType<typeof parseLink>;
export function parseTenderPage(
  input: unknown,
  businessId: string,
  scope: Scope,
  after?: string,
) {
  const r = object(input);
  if (
    r.businessId !== businessId ||
    r.day !== scope.day ||
    r.method !== scope.method ||
    r.currency !== "TRY" ||
    r.provenance !== provenance ||
    typeof r.timezone !== "string" ||
    !r.timezone ||
    !Array.isArray(r.items) ||
    r.items.length > 30 ||
    !(r.nextCursor === null || resourceId(r.nextCursor))
  )
    throw new Error("Invalid statement page");
  const items = r.items.map((value: unknown) => {
    const e = object(value);
    if (
      !resourceId(e.id) ||
      e.id === after ||
      (e.type !== "CHARGE" && e.type !== "REFUND") ||
      !amount(e.amountMinor) ||
      !date(e.createdAt)
    )
      throw new Error("Invalid ledger item");
    const link = e.link === null ? null : parseLink(e.link, businessId);
    if (link && (link.ledgerEntryId !== e.id || link.status !== "ACTIVE"))
      throw new Error("Invalid link identity");
    const consistent =
      link &&
      link.day === scope.day &&
      link.timezone === r.timezone &&
      link.method === scope.method &&
      link.type === e.type &&
      link.amountMinor === e.amountMinor;
    const linkStatus = !link
      ? "UNLINKED"
      : consistent
        ? "MANUALLY_LINKED"
        : "REVIEW_REQUIRED";
    if (e.linkStatus !== linkStatus) throw new Error("Invalid link status");
    return {
      id: e.id,
      type: e.type as "CHARGE" | "REFUND",
      amountMinor: e.amountMinor,
      createdAt: e.createdAt,
      link,
      linkStatus,
    };
  });
  if (
    new Set(items.map((e) => e.id)).size !== items.length ||
    (r.nextCursor !== null &&
      (items.length !== 30 || items.at(-1)?.id !== r.nextCursor))
  )
    throw new Error("Invalid ledger cursor");
  return { items, nextCursor: r.nextCursor, timezone: r.timezone };
}
export type TenderItem = ReturnType<typeof parseTenderPage>["items"][number];
export async function readTenderLinks(
  api: Api,
  businessId: string,
  scope: Scope,
  after?: string,
) {
  checkScope(scope);
  if (after !== undefined && !resourceId(after))
    throw new Error("Invalid cursor");
  return parseTenderPage(
    await api.request<unknown>(
      path(businessId) +
        "?day=" +
        scope.day +
        "&method=" +
        scope.method +
        (after ? "&after=" + after : ""),
    ),
    businessId,
    scope,
    after,
  );
}
export async function createTenderLink(
  api: Api,
  businessId: string,
  input: LinkInput,
) {
  checkScope(input);
  if (
    !resourceId(input.requestId) ||
    !resourceId(input.ledgerEntryId) ||
    !token(input.sourceAlias) ||
    !token(input.reference) ||
    !amount(input.amountMinor) ||
    !["CHARGE", "REFUND"].includes(input.type)
  )
    throw new Error("Ekstre işlem bilgilerini kontrol edin.");
  const r = parseLink(
    await api.request<unknown>(path(businessId), "POST", input),
    businessId,
  );
  if (
    r.status !== "ACTIVE" ||
    r.requestId !== input.requestId ||
    r.ledgerEntryId !== input.ledgerEntryId ||
    r.day !== input.day ||
    r.method !== input.method ||
    r.type !== input.type ||
    r.amountMinor !== input.amountMinor
  )
    throw new Error("Manual link receipt mismatch");
  return r;
}
export async function revokeTenderLink(
  api: Api,
  businessId: string,
  link: TenderLink,
) {
  if (link.status !== "ACTIVE" || !resourceId(link.id))
    throw new Error("Invalid active link");
  const r = parseLink(
    await api.request<unknown>(
      path(businessId) + "/" + link.id + "/revoke",
      "POST",
    ),
    businessId,
  );
  if (
    r.id !== link.id ||
    r.ledgerEntryId !== link.ledgerEntryId ||
    r.status !== "REVOKED" ||
    r.requestId !== link.requestId ||
    r.amountMinor !== link.amountMinor ||
    r.method !== link.method ||
    r.type !== link.type ||
    r.day !== link.day ||
    r.timezone !== link.timezone
  )
    throw new Error("Manual unlink receipt mismatch");
}
