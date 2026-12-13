import { object, resourceId } from "./finance/financial-cash.js";
import { hasAsciiControlCharacters } from "./control-characters.js";
import type { MvpApiClient } from "./mvp-client.js";

export const privacyLevels = [
  "PUBLIC_TO_EVERYONE",
  "FOLLOWER_OF_CREATOR",
  "MUTUAL_FOLLOW_FRIENDS",
  "SELF_ONLY",
] as const;

export type Privacy = (typeof privacyLevels)[number];
export const privacyLabels: Record<Privacy, string> = {
  PUBLIC_TO_EVERYONE: "Herkese açık",
  FOLLOWER_OF_CREATOR: "Takipçilerim",
  MUTUAL_FOLLOW_FRIENDS: "Karşılıklı takipleştiğim arkadaşlar",
  SELF_ONLY: "Yalnızca ben",
};

export const musicPolicy =
  "https://www.tiktok.com/legal/page/global/music-usage-confirmation/en";
export const brandedPolicy =
  "https://www.tiktok.com/legal/page/global/bc-policy/en";

export function isPrivacy(value: unknown): value is Privacy {
  return privacyLevels.some((privacy) => privacy === value);
}

export type ExportDraft = {
  businessId: string;
  displayName: string;
  videoUrl: string;
  durationSeconds: number;
  privacyOptions: Privacy[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  reviewId: string;
};

export type ExportOptions = {
  title: string;
  privacy: Privacy | "";
  allowComment: boolean;
  allowDuet: boolean;
  allowStitch: boolean;
  commercial: boolean;
  ownBrand: boolean;
  brandedContent: boolean;
  aiGenerated: boolean;
  acceptedDeclaration: boolean;
  approved: boolean;
};

export const initialOptions: ExportOptions = {
  title: "",
  privacy: "",
  allowComment: false,
  allowDuet: false,
  allowStitch: false,
  commercial: false,
  ownBrand: false,
  brandedContent: false,
  aiGenerated: false,
  acceptedDeclaration: false,
  approved: false,
};

export function canPublish(draft: ExportDraft, options: ExportOptions) {
  return (
    typeof options.title === "string" &&
    options.title.length <= 2200 &&
    !hasAsciiControlCharacters(options.title) &&
    isPrivacy(options.privacy) &&
    draft.privacyOptions.includes(options.privacy) &&
    [
      options.allowComment,
      options.allowDuet,
      options.allowStitch,
      options.commercial,
      options.ownBrand,
      options.brandedContent,
      options.aiGenerated,
    ].every((value) => typeof value === "boolean") &&
    !(draft.commentDisabled && options.allowComment) &&
    !(draft.duetDisabled && options.allowDuet) &&
    !(draft.stitchDisabled && options.allowStitch) &&
    options.commercial === (options.ownBrand || options.brandedContent) &&
    (!options.brandedContent ||
      options.privacy === "PUBLIC_TO_EVERYONE" ||
      options.privacy === "MUTUAL_FOLLOW_FRIENDS") &&
    options.acceptedDeclaration === true &&
    options.approved === true
  );
}

type Api = Pick<MvpApiClient, "request">;
export type ExportStatus =
  "REQUESTED" | "PROCESSING_DOWNLOAD" | "PUBLISH_COMPLETE" | "FAILED";

function path(businessId: string) {
  if (!resourceId(businessId)) throw new Error("Invalid business scope");
  return `/businesses/${businessId}/connectors/tiktok-direct`;
}

export async function readDraft(
  api: Api,
  businessId: string,
): Promise<ExportDraft> {
  const draft = object(await api.request<unknown>(path(businessId) + "/draft"));
  const {
    displayName,
    videoUrl,
    durationSeconds,
    privacyOptions,
    commentDisabled,
    duetDisabled,
    stitchDisabled,
    reviewId,
  } = draft;
  if (
    draft.businessId !== businessId ||
    typeof displayName !== "string" ||
    !displayName.trim() ||
    displayName.length > 500 ||
    hasAsciiControlCharacters(displayName) ||
    typeof videoUrl !== "string" ||
    videoUrl.length > 2048 ||
    typeof durationSeconds !== "number" ||
    !Number.isSafeInteger(durationSeconds) ||
    durationSeconds < 1 ||
    durationSeconds > 3600 ||
    !Array.isArray(privacyOptions) ||
    !privacyOptions.length ||
    privacyOptions.length > 4 ||
    !privacyOptions.every(isPrivacy) ||
    new Set(privacyOptions).size !== privacyOptions.length ||
    typeof commentDisabled !== "boolean" ||
    typeof duetDisabled !== "boolean" ||
    typeof stitchDisabled !== "boolean" ||
    typeof reviewId !== "string" ||
    !/^[a-f0-9]{64}$/.test(reviewId)
  )
    throw new Error("Invalid TikTok export draft");
  const url = new URL(videoUrl);
  if (
    url.href !== videoUrl ||
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/\.mp4$/i.test(url.pathname)
  )
    throw new Error("Invalid TikTok export media");
  return {
    businessId,
    displayName,
    videoUrl,
    durationSeconds,
    privacyOptions,
    commentDisabled,
    duetDisabled,
    stitchDisabled,
    reviewId,
  };
}

export async function submit(
  api: Api,
  draft: ExportDraft,
  options: ExportOptions,
  key: string,
) {
  if (!canPublish(draft, options) || !/^[A-Za-z0-9._:-]{8,128}$/.test(key))
    throw new Error("Invalid TikTok export approval");
  const result = object(
    await api.request<unknown>(path(draft.businessId) + "/publish", "POST", {
      ...options,
      reviewId: draft.reviewId,
      idempotencyKey: key,
    }),
  );
  if (result.businessId !== draft.businessId || result.status !== "REQUESTED")
    throw new Error("Invalid TikTok export receipt");
  return "REQUESTED" as const;
}

export async function readStatus(
  api: Api,
  businessId: string,
  key: string,
): Promise<ExportStatus> {
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key))
    throw new Error("Invalid TikTok export key");
  const result = object(
    await api.request<unknown>(
      path(businessId) + "/status/" + encodeURIComponent(key),
    ),
  );
  if (
    result.businessId !== businessId ||
    (result.status !== "PROCESSING_DOWNLOAD" &&
      result.status !== "PUBLISH_COMPLETE" &&
      result.status !== "FAILED")
  )
    throw new Error("Invalid TikTok export status");
  return result.status;
}
