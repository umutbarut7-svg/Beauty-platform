import {
  DESIRED_LOOK_NOTICE,
  validPhotoPolicy,
  type DesiredLookPhotoCapability,
  type VisualArea,
  type MvpVisualSession,
  type DesiredLookPhotoPreview,
} from "@beauty-platform/types";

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
