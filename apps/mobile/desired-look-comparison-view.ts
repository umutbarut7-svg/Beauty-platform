import {
  DESIRED_LOOK_COMPARISON_NOTICE,
  readDesiredLookComparison,
  validPhotoPolicy,
  type DesiredLookComparisonCapability,
  type DesiredLookComparisonReceipt,
  type MvpVisualSession,
} from "@beauty-platform/types";
import { activeWindow } from "./visual-window";
import { visibleVisualReport } from "./visual-report-view";

export function comparisonPolicy(raw: unknown, area: MvpVisualSession["area"]) {
  const r = raw as DesiredLookComparisonCapability | null;
  if (
    !r ||
    r.area !== area ||
    r.available !== true ||
    r.reason !== "COMPARISON_READY_FOR_AUTHORIZATION" ||
    !validPhotoPolicy(r.policy) ||
    !r.policy.notice.includes(DESIRED_LOOK_COMPARISON_NOTICE)
  )
    return null;
  return r.policy;
}
export function comparisonReceipt(
  session: MvpVisualSession,
  targetPhotoId: string,
  raw: unknown,
  now = Date.now(),
): DesiredLookComparisonReceipt {
  const r = raw as DesiredLookComparisonReceipt | null;
  if (
    !r ||
    !visibleVisualReport(session, now, session.area) ||
    session.status !== "PLAN" ||
    r.area !== session.area ||
    r.sessionId !== session.id ||
    r.targetPhotoId !== targetPhotoId ||
    r.attempts !== session.attempts ||
    !activeWindow(r.expiresAt, now) ||
    Date.parse(r.expiresAt) > Date.parse(session.expiresAt) ||
    ![
      "NOT_REQUESTED",
      "RUNNING",
      "READY",
      "FAILED",
      "EXPIRED",
      "POLICY_CHANGED",
      "REVOKED",
    ].includes(r.status)
  )
    throw new Error("Karşılaştırma doğrulanamadı.");
  const base = {
    area: session.area,
    sessionId: session.id,
    targetPhotoId,
    attempts: session.attempts,
    status: r.status,
    expiresAt: r.expiresAt,
  };
  if (r.status !== "READY") {
    if (r.comparison !== null) throw new Error("Karşılaştırma doğrulanamadı.");
    return { ...base, comparison: null };
  }
  const verified = readDesiredLookComparison(session.area, r.comparison);
  if (!verified) throw new Error("Karşılaştırma doğrulanamadı.");
  return { ...base, comparison: verified };
}
