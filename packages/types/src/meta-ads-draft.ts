import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";

type Api = Pick<MvpApiClient, "request">;
const numericId = /^[0-9]{1,32}$/;

function path(businessId: string, draftId: string) {
  if (!resourceId(businessId) || !resourceId(draftId))
    throw new Error("Invalid Meta draft scope");
  return `/businesses/${businessId}/connectors/meta-ads/drafts/${draftId}`;
}
function parseShell(value: unknown) {
  const state = object(value);
  if (typeof state.accountId !== "string" || !numericId.test(state.accountId))
    throw new Error("Invalid Meta draft account");
  if (state.status === "SENDING")
    return { status: "SENDING" as const, accountId: state.accountId };
  if (
    state.status === "CREATED_PAUSED" &&
    typeof state.campaignId === "string" &&
    numericId.test(state.campaignId)
  )
    return {
      status: "CREATED_PAUSED" as const,
      accountId: state.accountId,
      campaignId: state.campaignId,
    };
  throw new Error("Invalid Meta draft state");
}
export async function readMetaAdsDraft(
  api: Api,
  businessId: string,
  draftId: string,
) {
  const result = object(await api.request<unknown>(path(businessId, draftId)));
  if (
    result.businessId !== businessId ||
    result.draftId !== draftId ||
    !(
      result.accountId === null ||
      (typeof result.accountId === "string" && numericId.test(result.accountId))
    )
  )
    throw new Error("Invalid Meta draft scope");
  return {
    accountId: result.accountId,
    state: result.state === null ? null : parseShell(result.state),
  };
}
export async function createMetaAdsShell(
  api: Api,
  businessId: string,
  draftId: string,
  accountId: string,
) {
  const result = object(
    await api.request<unknown>(path(businessId, draftId), "POST", {
      expectedAccountId: accountId,
      approved: true,
      categoryDeclaration: "NO_SPECIAL_AD_CATEGORY",
    }),
  );
  if (
    result.businessId !== businessId ||
    result.draftId !== draftId ||
    result.accountId !== accountId
  )
    throw new Error("Invalid Meta draft receipt scope");
  const value = parseShell(result);
  if (value.status !== "CREATED_PAUSED")
    throw new Error("Unconfirmed Meta draft receipt");
  return value;
}
