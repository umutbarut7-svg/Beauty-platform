import {
  DESIRED_LOOK_NOTICE,
  validPhotoPolicy,
  type DesiredLookPhotoCapability,
  type VisualArea,
  type MvpVisualSession,
  type DesiredLookPhotoPreview,
  type DesiredLookDraftReceipt,
} from "./mvp-visual.js";
import {
  DESIRED_LOOK_COMPARISON_NOTICE,
  readDesiredLookComparison,
  type DesiredLookComparisonCapability,
  type DesiredLookComparisonReceipt,
} from "./desired-look-comparison.js";
import {
  activeWindow,
  reportPreviewUri,
  visibleVisualReport,
} from "./visual-report-read.js";
import type { MvpApiClient } from "./mvp-client.js";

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

export type ExistingDesiredLook = {
  draft: NonNullable<DesiredLookDraftReceipt["draft"]>;
  status: "POLICY_REQUIRED" | "UNAVAILABLE" | "READ";
  receipt: DesiredLookComparisonReceipt | null;
};

const targetPath = (session: MvpVisualSession) =>
  "/mvp/v1/visual/sessions/" + encodeURIComponent(session.id) + "/target";
function currentSource(session: MvpVisualSession, now: number) {
  return (
    session.status === "PLAN" &&
    !!visibleVisualReport(session, now, session.area) &&
    /^[A-Za-z0-9_-]{1,64}$/.test(session.id)
  );
}
// Only retrieve existing consent-scoped results. No upload, grant or AI POST.
export async function readExistingDesiredLook(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  sourceConsentId: string,
  isCurrent: () => boolean,
  now: () => number = Date.now,
): Promise<ExistingDesiredLook | null> {
  if (
    !isCurrent() ||
    !currentSource(session, now()) ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(sourceConsentId)
  )
    return null;
  const path = targetPath(session),
    query = "?area=" + session.area;
  const linked = readDesiredLookDraft(
    session,
    await api.request(path + query),
    now(),
  );
  if (!isCurrent() || !linked.draft) return null;
  const draft = linked.draft;
  if (draft.consentId === sourceConsentId)
    throw new Error("Hedef fotoğraf izni ayrı olarak doğrulanamadı.");
  const current = () =>
    isCurrent() &&
    currentSource(session, now()) &&
    activeWindow(draft.expiresAt, now());
  if (!current()) return null;
  try {
    const policy = comparisonPolicy(
      await api.request("/mvp/v1/visual/targets/comparison-policy" + query),
      session.area,
    );
    if (!current()) return null;
    if (!policy) return { draft, status: "POLICY_REQUIRED", receipt: null };
    const receipt = comparisonReceipt(
      session,
      draft.targetPhotoId,
      await api.request(path + "/comparison" + query),
      now(),
    );
    if (!current()) return null;
    if (
      Date.parse(receipt.expiresAt) > Date.parse(draft.expiresAt) ||
      (["READY", "RUNNING", "FAILED"].includes(receipt.status) &&
        Date.parse(receipt.expiresAt) > now() + policy.retentionHours * 3600000)
    )
      throw new Error("Karşılaştırma izni doğrulanamadı.");
    return { draft, status: "READ", receipt };
  } catch {
    // Preserve only the validated target grant, never an unverifiable report.
    // Revocation of the independent comparison grant remains available.
    return current() ? { draft, status: "UNAVAILABLE", receipt: null } : null;
  }
}

export async function withdrawExistingDesiredLookComparison(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  draft: ExistingDesiredLook["draft"],
  now = Date.now(),
) {
  if (
    !currentSource(session, now) ||
    !activeWindow(draft.expiresAt, now) ||
    Date.parse(draft.expiresAt) > Date.parse(session.expiresAt) ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(draft.targetPhotoId)
  )
    throw new Error("Hedef izni doğrulanamadı.");
  const result = await api.request<{
    status?: string;
    comparisonOutputCleared?: boolean;
  }>(targetPath(session) + "/comparison/withdraw", "POST", {
    area: session.area,
    expectedAttempt: session.attempts,
    targetPhotoId: draft.targetPhotoId,
  });
  if (result?.status === "REVOKED" && result.comparisonOutputCleared === true)
    return "REVOKED" as const;
  if (result?.status === "NOT_REQUESTED") return "NOT_REQUESTED" as const;
  throw new Error("Karşılaştırma izninin geri çekildiği doğrulanamadı.");
}

// Whole target grant withdrawal is separate from the two-photo comparison and
// must never accidentally revoke the selected self-analysis consent.
export async function withdrawExistingDesiredLookPhoto(
  api: Pick<MvpApiClient, "request">,
  session: MvpVisualSession,
  draft: ExistingDesiredLook["draft"],
  sourceConsentId: string,
  now = Date.now(),
) {
  if (
    !currentSource(session, now) ||
    !activeWindow(draft.expiresAt, now) ||
    Date.parse(draft.expiresAt) > Date.parse(session.expiresAt) ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(draft.consentId) ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(sourceConsentId) ||
    draft.consentId === sourceConsentId
  )
    throw new Error("Hedef fotoğraf izni doğrulanamadı.");
  const receipt = await api.request<{
    status?: string;
    physicalErasure?: string;
  }>(
    "/mvp/v1/photos/consents/" +
      encodeURIComponent(draft.consentId) +
      "/withdraw",
    "POST",
  );
  if (
    receipt?.status !== "REVOKED" ||
    receipt.physicalErasure !== "PENDING_WORKER"
  )
    throw new Error("Hedef fotoğraf izninin geri çekildiği doğrulanamadı.");
  return receipt;
}
