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

export async function validateDraft(
  api: Api,
  businessId: string,
  draftId: string,
  form: Form,
) {
  if (!resourceId(draftId) || !complete(form))
    throw new Error("Incomplete Google Ads proposal");
  const result = object(
    await api.request<unknown>(path(businessId) + "/" + draftId, "POST", {
      accountId: form.accountId,
      dailyBudgetMinor: form.dailyBudgetMinor,
      maximumCpcMinor: form.maximumCpcMinor,
      geoTargetId: form.geoTargetId,
      exactKeyword: form.exactKeyword,
      headlines: [form.headline1, form.headline2, form.headline3],
      descriptions: [form.description1, form.description2],
      euPoliticalAdvertising: form.declaration === "YES",
      approved: true,
    }),
  );
  if (
    result.businessId !== businessId ||
    result.draftId !== draftId ||
    result.accountId !== form.accountId ||
    result.status !== "VALIDATED_ONLY"
  )
    throw new Error("Invalid Google Ads validation receipt");
}
