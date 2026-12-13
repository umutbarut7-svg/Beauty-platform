import type { MvpApiClient } from "./mvp-client.js";
import { object, resourceId } from "./finance/financial-cash.js";

type Api = Pick<MvpApiClient, "request">;

function path(businessId: string) {
  if (!resourceId(businessId)) throw new Error("Invalid business scope");
  return `/businesses/${businessId}/connectors/google-ads/draft-validation`;
}

export const fields = [
  ["accountId", "Google Ads hesap kimliği", 10],
  ["dailyBudgetMinor", "Günlük bütçe (kuruş)", 12],
  ["maximumCpcMinor", "Azami tıklama başı teklif (kuruş)", 12],
  ["geoTargetId", "Google coğrafi hedef kimliği", 12],
  ["exactKeyword", "Tam eşleşen anahtar kelime", 80],
  ["headline1", "Başlık 1", 30],
  ["headline2", "Başlık 2", 30],
  ["headline3", "Başlık 3", 30],
  ["description1", "Açıklama 1", 90],
  ["description2", "Açıklama 2", 90],
] as const;

type Field = (typeof fields)[number][0];
export type Form = Record<Field, string> & { declaration: "" | "YES" | "NO" };
export const emptyForm: Form = {
  accountId: "",
  dailyBudgetMinor: "",
  maximumCpcMinor: "",
  geoTargetId: "",
  exactKeyword: "",
  headline1: "",
  headline2: "",
  headline3: "",
  description1: "",
  description2: "",
  declaration: "",
};

export async function isEnabled(api: Api, businessId: string) {
  const result = object(await api.request<unknown>(path(businessId)));
  if (result.businessId !== businessId || typeof result.enabled !== "boolean")
    throw new Error("Invalid Google Ads validation scope");
  return result.enabled;
}

export function complete(form: Form) {
  return (
    /^[0-9]{10}$/.test(form.accountId) &&
    /^[1-9][0-9]{0,11}$/.test(form.dailyBudgetMinor) &&
    /^[1-9][0-9]{0,11}$/.test(form.maximumCpcMinor) &&
    /^[1-9][0-9]{0,11}$/.test(form.geoTargetId) &&
    (form.declaration === "YES" || form.declaration === "NO") &&
    fields.every(([key]) => form[key].trim().length > 0)
  );
}

function proposal(form: Form) {
  return {
    accountId: form.accountId,
    dailyBudgetMinor: form.dailyBudgetMinor,
    maximumCpcMinor: form.maximumCpcMinor,
    geoTargetId: form.geoTargetId,
    exactKeyword: form.exactKeyword,
    headlines: [form.headline1, form.headline2, form.headline3],
    descriptions: [form.description1, form.description2],
    euPoliticalAdvertising: form.declaration === "YES",
    approved: true,
  };
}

export async function validateDraft(
  api: Api,
  businessId: string,
  draftId: string,
  form: Form,
) {
  if (!resourceId(draftId) || !complete(form))
    throw new Error("Incomplete Google Ads proposal");
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/" + draftId,
      "POST",
      proposal(form),
    ),
  );
  if (
    result.businessId !== businessId ||
    result.draftId !== draftId ||
    result.accountId !== form.accountId ||
    result.status !== "VALIDATED_ONLY"
  )
    throw new Error("Invalid Google Ads validation receipt");
  const fingerprint = result.validationFingerprint;
  if (fingerprint === undefined) return undefined;
  if (typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint))
    throw new Error("Invalid Google Ads validation receipt");
  return fingerprint;
}

function pausedPath(businessId: string, draftId: string) {
  if (!resourceId(draftId)) throw new Error("Invalid Google Ads draft");
  return path(businessId) + "/" + draftId + "/paused-campaign";
}

export async function createPaused(
  api: Api,
  businessId: string,
  draftId: string,
  form: Form,
  validationFingerprint: string,
) {
  if (!complete(form) || !/^[a-f0-9]{64}$/.test(validationFingerprint))
    throw new Error("Incomplete Google Ads creation approval");
  return pausedReceipt(
    await api.request<unknown>(pausedPath(businessId, draftId), "POST", {
      ...proposal(form),
      createApproved: true,
      validationFingerprint,
    }),
    businessId,
    draftId,
    form.accountId,
  );
}

export async function pausedStatus(
  api: Api,
  businessId: string,
  draftId: string,
) {
  return pausedReceipt(
    await api.request<unknown>(pausedPath(businessId, draftId)),
    businessId,
    draftId,
  );
}

function pausedReceipt(
  input: unknown,
  businessId: string,
  draftId: string,
  createdAccount?: string,
) {
  const result = object(input);
  if (result.businessId !== businessId || result.draftId !== draftId)
    throw new Error("Invalid Google Ads campaign scope");
  if (
    result.status === "CREATED_PAUSED" &&
    typeof result.accountId === "string" &&
    /^[0-9]{10}$/.test(result.accountId) &&
    (createdAccount === undefined || result.accountId === createdAccount) &&
    typeof result.campaignId === "string" &&
    /^[1-9][0-9]*$/.test(result.campaignId)
  )
    return (
      "Duraklatılmış Google Ads kampanyası oluşturuldu (" +
      result.campaignId +
      ")."
    );
  if (createdAccount === undefined) {
    if (result.status === "NOT_SENT")
      return "Google Ads kampanyası henüz gönderilmedi.";
    if (
      result.status === "CHECK_PROVIDER" &&
      typeof result.accountId === "string" &&
      /^[0-9]{10}$/.test(result.accountId)
    )
      return (
        "Sonuç doğrulanamadı. Tekrar göndermeden önce " +
        result.accountId +
        " numaralı Google Ads hesabını kontrol edin."
      );
  }
  throw new Error("Invalid Google Ads campaign receipt");
}
