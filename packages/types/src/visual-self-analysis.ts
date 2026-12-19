import { ApiError, type MvpApiClient } from "./mvp-client.js";
import {
  REUSABLE_VISUAL_NOTICE,
  type MvpVisualSession,
  type PhotoCapability,
  type ReusableVisualConsent,
  type VisualArea,
} from "./mvp-visual.js";
import { activeWindow, visibleVisualReport } from "./visual-report-read.js";
import {
  areaCapability,
  areaReadinessMessage,
  unchangedPhotoPolicy,
} from "./visual-readiness.js";
import {
  scopedVisualConsent,
  scopedVisualPhoto,
} from "./visual-session-scope.js";
import { validSession } from "./visual-session-guard.js";
import {
  readReusableVisualConsent,
  confirmWithdrawal,
  confirmUnusedPhotoDiscard,
  withUploadConsent,
} from "./visual-upload-consent.js";
import { MAX_PHOTO_BYTES, photoEncoding } from "./visual-photo-preparation.js";
import type { VisualAdmission } from "./visual-admission.js";

type Api = Pick<MvpApiClient, "request">;
type Policy = NonNullable<PhotoCapability["policy"]>;
export type VisualSelfSetup = {
  capability: PhotoCapability;
  grant: ReusableVisualConsent | null;
};
const path = (area: VisualArea) => "/mvp/v1/photos/policy?area=" + area;
const grantPath = (area: VisualArea) =>
  "/mvp/v1/photos/consents/current?area=" + area;
const supportsReusable = (policy: Policy) =>
  policy.notice.includes(REUSABLE_VISUAL_NOTICE);

export async function readVisualSelfSetup(
  api: Api,
  area: VisualArea,
  current: () => boolean,
): Promise<VisualSelfSetup | null> {
  if (!current()) return null;
  const capability = areaCapability(await api.request(path(area)), area);
  if (!current()) return null;
  const grant =
    capability.policy && supportsReusable(capability.policy)
      ? readReusableVisualConsent(
          await api.request(grantPath(area)),
          area,
          capability.policy.version,
        )
      : null;
  return current() ? { capability, grant } : null;
}

// Never carry undeclared provider fields, raw photo references, or results
// for an invalid state into client rendering.
export function projectSelfSession(
  raw: MvpVisualSession,
  area: VisualArea,
  previous?: MvpVisualSession,
  now = Date.now(),
): MvpVisualSession | null {
  if (!validSession(raw, area, previous, now)) return null;
  const output =
    raw.status === "PLAN" || raw.status === "NEEDS_INFORMATION"
      ? visibleVisualReport(raw, now, area)
      : null;
  if ((raw.status === "PLAN" || raw.status === "NEEDS_INFORMATION") && !output)
    return null;
  const { id, status, attempts, expiresAt, provider, model } = raw;
  return { area, id, status, attempts, expiresAt, provider, model, output };
}
export async function readSelfSession(
  api: Api,
  area: VisualArea,
  scope: { id: string; expiresAt: string },
  current: () => boolean,
  previous?: MvpVisualSession,
) {
  if (
    !current() ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(scope.id) ||
    !activeWindow(scope.expiresAt)
  )
    return null;
  const raw = await api.request<MvpVisualSession>(
    "/mvp/v1/visual/sessions/" + encodeURIComponent(scope.id) + "?area=" + area,
  );
  if (!current()) return null;
  const session = projectSelfSession(raw, area, previous);
  if (
    !session ||
    session.id !== scope.id ||
    Date.parse(session.expiresAt) > Date.parse(scope.expiresAt)
  )
    throw new Error("Danışmanlık kaydı doğrulanamadı.");
  return session;
}

export type VisualCareSuggestion = {
  area: VisualArea;
  step: string;
  expiresAt: string;
  sessionId: string;
  attempts: number;
};

// A report step is only a draft source, never authorization to write a care
// plan. Re-read the exact owner-scoped report before transfer and again before
// saving, without launching any analysis or sharing a photo.
export async function verifyVisualCareSuggestion(
  api: Api,
  source: VisualCareSuggestion,
  current: () => boolean,
): Promise<void> {
  const invalid = () => new Error("Kaynak bakım önerisi artık doğrulanamıyor.");
  if (
    !current() ||
    !["HAIR", "SKIN", "NAIL"].includes(source.area) ||
    typeof source.step !== "string" ||
    !source.step.trim() ||
    source.step.length > 220 ||
    !Number.isInteger(source.attempts) ||
    source.attempts < 1 ||
    !activeWindow(source.expiresAt)
  )
    throw invalid();
  const report = await readSelfSession(
    api,
    source.area,
    { id: source.sessionId, expiresAt: source.expiresAt },
    current,
  );
  if (
    !report ||
    report.status !== "PLAN" ||
    report.attempts !== source.attempts ||
    Date.parse(report.expiresAt) !== Date.parse(source.expiresAt) ||
    !report.output?.steps.includes(source.step) ||
    !current()
  )
    throw invalid();
}

type Input = {
  area: VisualArea;
  policy: Policy;
  grant: ReusableVisualConsent | null;
  accepted: boolean;
  photo: Blob;
  intent: string;
  target: string;
};
export type SelfCreateResult =
  | { state: "CREATED"; session: MvpVisualSession; consentId: string }
  | { state: "BLOCKED" | "UNCERTAIN"; message: string };
const blocked = (message: string): SelfCreateResult => ({
  state: "BLOCKED",
  message,
});
const uncertain = (message: string): SelfCreateResult => ({
  state: "UNCERTAIN",
  message,
});

// One explicit create flow. Re-read the exact published policy and durable
// grant before upload. Never turn a timed-out write into an automatic retry.
export async function createVisualSelfSession(
  api: Api,
  input: Input,
  current: () => boolean,
): Promise<SelfCreateResult> {
  const { area, policy, photo } = input;
  const intent = input.intent.trim(),
    target = input.target.trim();
  if (
    !current() ||
    !intent ||
    !target ||
    intent.length > 1000 ||
    target.length > 1000 ||
    !photo.size ||
    photo.size > MAX_PHOTO_BYTES ||
    photo.type !== "image/jpeg"
  )
    return blocked("Fotoğraf ve danışmanlık bilgilerini kontrol edin.");
  if (
    photoEncoding(new Uint8Array(await photo.slice(0, 64).arrayBuffer())) !==
      "jpeg" ||
    !current()
  )
    return blocked("Fotoğraf doğrulanamadı.");
  const fresh = areaCapability(await api.request(path(area)), area);
  if (!current()) return blocked("Danışmanlık kapatıldı.");
  if (!unchangedPhotoPolicy(policy, fresh, area))
    return blocked(
      fresh.available
        ? "İzin koşulları değişti. Fotoğraf gönderilmedi."
        : areaReadinessMessage(fresh),
    );
  const reusable = supportsReusable(policy);
  const existing = reusable
    ? readReusableVisualConsent(
        await api.request(grantPath(area)),
        area,
        policy.version,
      )
    : null;
  if (!current()) return blocked("Danışmanlık kapatıldı.");
  if (input.grant && (!existing || existing.id !== input.grant.id))
    return blocked("Fotoğraf izni artık geçerli değil. Yeniden kontrol edin.");
  if (!existing && !input.accepted)
    return blocked("Yeni fotoğraf izni gerekiyor.");
  let consent: unknown = existing;
  if (!existing) {
    try {
      consent = await api.request("/mvp/v1/photos/consents", "POST", {
        policyVersion: policy.version,
        area,
        accepted: true,
        acceptedNotice: policy.notice,
        acceptedRetentionHours: policy.retentionHours,
        ...(reusable ? { reusable: true } : {}),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      return uncertain(
        "İzin kaydının sonucu doğrulanamadı. Yeniden işlem yapmadan izin ve danışmanlık kayıtlarını kontrol edin.",
      );
    }
  }
  if (
    !scopedVisualConsent(consent, area, policy.version) ||
    !("expiresAt" in consent) ||
    typeof consent.expiresAt !== "string" ||
    !activeWindow(consent.expiresAt) ||
    ("purpose" in consent &&
      consent.purpose !== undefined &&
      consent.purpose !== "SELF_ANALYSIS") ||
    (reusable && (!("reusable" in consent) || consent.reusable !== true))
  )
    return uncertain(
      "Fotoğraf izni doğrulanamadı. Fotoğraf gönderilmedi; kayıtları kontrol edin.",
    );
  const grant = { id: consent.id, expiresAt: consent.expiresAt };
  const form = new FormData();
  form.append("photo", photo, "consultation.jpg");
  let uploaded: string | undefined;
  let uploadStarted = false;
  let cleanupUnconfirmed = false;
  try {
    const next = await withUploadConsent(
      async () => {
        if (!current() || !activeWindow(grant.expiresAt)) return null;
        uploadStarted = true;
        const result = await api.request<unknown>(
          "/mvp/v1/photos/upload/" +
            encodeURIComponent(grant.id) +
            "?area=" +
            area,
          "POST",
          form,
          { multipart: true, timeoutMs: 45000 },
        );
        if (scopedVisualPhoto(result, area)) uploaded = result.id;
        if (
          !current() ||
          !scopedVisualPhoto(result, area) ||
          !("expiresAt" in result) ||
          typeof result.expiresAt !== "string" ||
          !activeWindow(result.expiresAt) ||
          Date.parse(result.expiresAt) > Date.parse(grant.expiresAt)
        )
          return null;
        const raw = await api.request<MvpVisualSession>(
          "/mvp/v1/visual/sessions",
          "POST",
          { area, photoId: result.id, intent, target },
        );
        const session = projectSelfSession(raw, area);
        if (
          !current() ||
          !session ||
          session.status !== "CREATED" ||
          Date.parse(session.expiresAt) > Date.parse(result.expiresAt)
        )
          return null;
        return session;
      },
      async () => {
        // A reusable grant may cover many earlier photos. Never withdraw it
        // as cleanup for just one failed or interrupted upload.
        if (!reusable)
          return confirmWithdrawal(() =>
            api.request(
              "/mvp/v1/photos/consents/" +
                encodeURIComponent(grant.id) +
                "/withdraw",
              "POST",
            ),
          );
        if (uploadStarted && !uploaded)
          throw new Error("Yeni fotoğrafın durumu belirsiz.");
        if (uploaded)
          await confirmUnusedPhotoDiscard(() =>
            api.request(
              "/mvp/v1/photos/" +
                encodeURIComponent(uploaded!) +
                "/discard-unused",
              "POST",
            ),
          );
      },
      () => {},
      () => {
        cleanupUnconfirmed = true;
      },
    );
    if (next) return { state: "CREATED", session: next, consentId: grant.id };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw error;
  }
  if (cleanupUnconfirmed || uploadStarted)
    return uncertain(
      "Yeni fotoğraf veya danışmanlık sonucu doğrulanamadı. Önceki izinler korunur; yeniden işlem yapmadan kayıtları kontrol edin.",
    );
  return blocked(
    "Danışmanlık oluşturulmadı. İzin ve fotoğraf durumunu tekrar kontrol edin.",
  );
}

export type SelfAttemptResult =
  | { state: "UPDATED"; session: MvpVisualSession }
  | { state: "BLOCKED" | "UNCERTAIN"; message: string };
export async function submitVisualSelfAttempt(
  api: Api,
  admission: VisualAdmission,
  area: VisualArea,
  session: MvpVisualSession,
  answers: string[],
  current: () => boolean,
): Promise<SelfAttemptResult> {
  let submitted = false;
  let updated: MvpVisualSession | null = null;
  try {
    const reason = await admission.run(
      api,
      area,
      session,
      answers,
      current,
      async () => {
        submitted = true;
        const raw = await api.request<MvpVisualSession>(
          "/mvp/v1/visual/sessions/" +
            encodeURIComponent(session.id) +
            "/analyze",
          "POST",
          {
            area,
            expectedAttempt: session.attempts,
            answers:
              session.status === "NEEDS_INFORMATION"
                ? answers.map((x) => x.trim())
                : [],
          },
          { timeoutMs: 45000 },
        );
        const next = projectSelfSession(raw, area, session);
        if (current() && next?.attempts === session.attempts + 1)
          updated = next;
      },
    );
    if (updated) return { state: "UPDATED", session: updated };
    if (!submitted)
      return {
        state: "BLOCKED",
        message: reason ?? "Analiz başlatılmadı. Güncel durumu kontrol edin.",
      };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) throw error;
    if (!submitted)
      return {
        state: "BLOCKED",
        message: "Analiz izni veya durumu doğrulanamadı.",
      };
  }
  return {
    state: "UNCERTAIN",
    message:
      "Analiz isteğinin sonucu doğrulanamadı. Yeni bir analiz başlatmadan durumu yenileyin.",
  };
}
