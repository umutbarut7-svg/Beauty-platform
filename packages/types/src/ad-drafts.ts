import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";

type Api = Pick<MvpApiClient, "request">;
type Channel = "META" | "GOOGLE_ADS";
type DraftInput = {
  channel: Channel;
  name: string;
  copy: string;
  serviceId: string;
  budgetMinor: string;
  requestId: string;
};

function endpoint(businessId: string) {
  if (!resourceId(businessId)) throw new Error("Invalid business scope");
  return `/businesses/${businessId}/growth/ad-drafts`;
}
function parse(value: unknown) {
  const row = object(value);
  if (
    !resourceId(row.id) ||
    !resourceId(row.serviceId) ||
    row.status !== "DRAFT" ||
    (row.channel !== "META" && row.channel !== "GOOGLE_ADS") ||
    typeof row.name !== "string" ||
    !row.name.trim() ||
    row.name.length > 100 ||
    typeof row.copy !== "string" ||
    !row.copy.trim() ||
    row.copy.length > 500 ||
    typeof row.budgetMinor !== "string" ||
    !/^[1-9][0-9]{0,11}$/.test(row.budgetMinor) ||
    typeof row.currency !== "string" ||
    !/^[A-Z]{3}$/.test(row.currency)
  )
    throw new Error("Invalid advertisement draft receipt");
  return {
    id: row.id,
    serviceId: row.serviceId,
    channel: row.channel,
    name: row.name,
    copy: row.copy,
    budgetMinor: row.budgetMinor,
    currency: row.currency,
  };
}

export async function readAdDrafts(api: Api, businessId: string) {
  const result = object(await api.request<unknown>(endpoint(businessId)));
  if (
    result.businessId !== businessId ||
    !Array.isArray(result.items) ||
    result.items.length > 50
  )
    throw new Error("Invalid advertisement draft scope");
  return result.items.map(parse);
}

export async function saveAdDraft(
  api: Api,
  businessId: string,
  input: DraftInput,
) {
  const result = object(
    await api.request<unknown>(endpoint(businessId), "POST", input),
  );
  const draft = parse(result);
  if (
    result.businessId !== businessId ||
    draft.serviceId !== input.serviceId ||
    draft.channel !== input.channel ||
    draft.budgetMinor !== input.budgetMinor ||
    draft.name !== input.name.trim() ||
    draft.copy !== input.copy.trim()
  )
    throw new Error("Advertisement draft receipt mismatch");
  return draft;
}
