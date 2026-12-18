import {
  DESIRED_LOOK_NOTICE,
  validPhotoPolicy,
  type DesiredLookPhotoCapability,
  type VisualArea,
  type MvpVisualSession,
  type DesiredLookPhotoPreview,
  type DesiredLookDraftReceipt,
} from "@beauty-platform/types";

import { activeWindow } from "./visual-window";
import { reportPreviewUri } from "./visual-report-view";

export function desiredLookPolicy(raw: unknown, area: VisualArea) {
  const value = raw as DesiredLookPhotoCapability | null;
  if (
    !value ||
    value.area !== area ||
    value.purpose !== "DESIRED_LOOK" ||
    value.available !== true ||
    value.comparisonStatus !== "PROVIDER_ACCEPTANCE_REQUIRED" ||
    !validPhotoPolicy(value.policy) ||
    !value.policy.notice.includes(DESIRED_LOOK_NOTICE)
  )
    return null;
  return value.policy;
}

// Bind a private preview to the exact report, target, area and attempt.
export function desiredLookPreviewUri(
  session: MvpVisualSession,
  targetId: string,
  raw: unknown,
  now = Date.now(),
) {
  const preview = raw as DesiredLookPhotoPreview | null;
  if (
    session.status !== "PLAN" ||
    !preview ||
    preview.targetPhotoId !== targetId ||
    preview.comparisonStatus !== "PROVIDER_ACCEPTANCE_REQUIRED"
  )
    return null;
  return reportPreviewUri(session, preview, now);
}

export function readDesiredLookDraft(
  session: MvpVisualSession,
  raw: unknown,
  now = Date.now(),
): DesiredLookDraftReceipt {
  const r = raw as DesiredLookDraftReceipt | null;
  if (
    !r ||
    r.area !== session.area ||
    r.sessionId !== session.id ||
    r.attempts !== session.attempts ||
    r.comparisonStatus !== "PROVIDER_ACCEPTANCE_REQUIRED" ||
    session.status !== "PLAN" ||
    !activeWindow(session.expiresAt, now)
  )
    throw new Error("Hedef taslağı doğrulanamadı.");
  const base = {
    area: session.area,
    sessionId: session.id,
    attempts: session.attempts,
    comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED" as const,
  };
  if (r.draft === null) return { ...base, draft: null };
  const id = (value: unknown) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
  if (
    !r.draft ||
    !id(r.draft.targetPhotoId) ||
    !id(r.draft.consentId) ||
    !activeWindow(r.draft.expiresAt, now) ||
    Date.parse(r.draft.expiresAt) > Date.parse(session.expiresAt)
  )
    throw new Error("Hedef taslağı doğrulanamadı.");
  return {
    ...base,
    draft: {
      targetPhotoId: r.draft.targetPhotoId,
      consentId: r.draft.consentId,
      expiresAt: r.draft.expiresAt,
    },
  };
}
