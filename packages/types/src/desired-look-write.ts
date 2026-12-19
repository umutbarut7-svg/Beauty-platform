import type { MvpApiClient } from "./mvp-client.js";
import type { MvpVisualSession, PhotoCapability } from "./mvp-visual.js";
import {
  comparisonPolicy,
  comparisonReceipt,
  desiredLookPolicy,
  desiredLookPreviewUri,
  readDesiredLookDraft,
  type ExistingDesiredLook,
} from "./desired-look-read.js";
import { readSelfSession } from "./visual-self-analysis.js";
import {
  activeWindow,
  reportPreviewUri,
  type ReportPreview,
} from "./visual-report-read.js";
import {
  scopedVisualConsent,
  scopedVisualPhoto,
} from "./visual-session-scope.js";
import {
  confirmWithdrawal,
  withUploadConsent,
} from "./visual-upload-consent.js";
import { MAX_PHOTO_BYTES, photoEncoding } from "./visual-photo-preparation.js";
type Api = Pick<MvpApiClient, "request">;
type Policy = NonNullable<PhotoCapability["policy"]>;
type Draft = ExistingDesiredLook["draft"];
type Source = { session: MvpVisualSession; consentId: string };
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(v);
const path = (session: MvpVisualSession) =>
  "/mvp/v1/visual/sessions/" + encodeURIComponent(session.id) + "/target";
const samePolicy = (a: Policy, b: Policy | null) =>
  !!b &&
  a.version === b.version &&
  a.notice === b.notice &&
  a.retentionHours === b.retentionHours;
const sameDraft = (a: Draft, b: Draft) =>
  a.targetPhotoId === b.targetPhotoId &&
  a.consentId === b.consentId &&
  Date.parse(b.expiresAt) <= Date.parse(a.expiresAt);
async function sourceDraft(api: Api, source: Source, current: () => boolean) {
  if (!current() || !id(source.consentId) || source.session.status !== "PLAN")
    throw new Error("Kaynak rapor doğrulanamadı.");
  const { session } = source;
  const fresh = await readSelfSession(
    api,
    session.area,
    session,
    current,
    session,
  );
  if (
    !fresh ||
    fresh.status !== "PLAN" ||
    fresh.attempts !== session.attempts ||
    !current()
  )
    throw new Error("Kaynak rapor değişti. Raporu yeniden açın.");
  const linked = readDesiredLookDraft(
    fresh,
    await api.request(path(fresh) + "?area=" + fresh.area),
  );
  if (!current() || linked.draft?.consentId === source.consentId)
    throw new Error("Hedef fotoğraf izni ayrı doğrulanamadı.");
  return { session: fresh, draft: linked.draft };
}
export async function readTargetCreationSetup(
  api: Api,
  source: Source,
  current: () => boolean,
) {
  const { session, draft } = await sourceDraft(api, source, current);
  if (draft) return { draft, policy: null };
  const policy = desiredLookPolicy(
    await api.request("/mvp/v1/visual/targets/policy?area=" + session.area),
    session.area,
  );
  if (!current()) throw new Error("Danışmanlık kapatıldı.");
  return { draft: null, policy };
}
export async function createTargetDraft(
  api: Api,
  source: Source,
  input: {
    policy: Policy;
    photo: Blob;
    rightsConfirmed: boolean;
    accepted: boolean;
  },
  current: () => boolean,
) {
  if (
    !current() ||
    !input.accepted ||
    !input.rightsConfirmed ||
    !input.photo.size ||
    input.photo.size > MAX_PHOTO_BYTES ||
    input.photo.type !== "image/jpeg" ||
    photoEncoding(
      new Uint8Array(await input.photo.slice(0, 64).arrayBuffer()),
    ) !== "jpeg"
  )
    throw new Error("Hedef fotoğrafı ve ayrı izni kontrol edin.");
  const fresh = await readTargetCreationSetup(api, source, current);
  if (fresh.draft)
    throw new Error("Mevcut hedefi yeniden açın; yeni fotoğraf gönderilmedi.");
  if (!samePolicy(input.policy, fresh.policy) || !current())
    throw new Error("Hedef izin koşulları değişti; fotoğraf gönderilmedi.");
  const { session, consentId } = source;
  const grant = await api.request<{
    id: string;
    area: string;
    purpose: string;
    policyVersion: string;
    expiresAt: string;
  }>("/mvp/v1/visual/targets/consents", "POST", {
    area: session.area,
    policyVersion: input.policy.version,
    acceptedNotice: input.policy.notice,
    acceptedRetentionHours: input.policy.retentionHours,
    accepted: true,
    rightsConfirmed: true,
  });
  if (
    !scopedVisualConsent(grant, session.area, input.policy.version) ||
    grant.purpose !== "DESIRED_LOOK" ||
    grant.id === consentId ||
    !activeWindow(grant.expiresAt) ||
    Date.parse(grant.expiresAt) >
      Date.now() + input.policy.retentionHours * 3600000
  )
    throw new Error(
      "Yeni hedef izni doğrulanamadı. İzinlerim bölümünü kontrol edin.",
    );
  let cleanupUnconfirmed = false;
  let result: Draft | null = null;
  try {
    result = await withUploadConsent(
      async () => {
        if (!current() || !activeWindow(session.expiresAt)) return null;
        const form = new FormData();
        form.append("photo", input.photo, "target.jpg");
        const photo = await api.request<{
          id: string;
          area: string;
          purpose: string;
          expiresAt: string;
        }>(
          "/mvp/v1/visual/targets/upload/" +
            encodeURIComponent(grant.id) +
            "?area=" +
            session.area,
          "POST",
          form,
          { multipart: true, timeoutMs: 45000 },
        );
        if (
          !current() ||
          !scopedVisualPhoto(photo, session.area) ||
          photo.purpose !== "DESIRED_LOOK" ||
          !activeWindow(photo.expiresAt) ||
          Date.parse(photo.expiresAt) > Date.parse(grant.expiresAt)
        )
          return null;
        const linked = readDesiredLookDraft(
          session,
          await api.request(path(session), "POST", {
            area: session.area,
            expectedAttempt: session.attempts,
            targetPhotoId: photo.id,
          }),
        );
        if (
          !current() ||
          linked.draft?.targetPhotoId !== photo.id ||
          linked.draft.consentId !== grant.id ||
          Date.parse(linked.draft.expiresAt) > Date.parse(photo.expiresAt)
        )
          return null;
        return linked.draft;
      },
      () =>
        confirmWithdrawal(() =>
          api.request(
            "/mvp/v1/photos/consents/" +
              encodeURIComponent(grant.id) +
              "/withdraw",
            "POST",
          ),
        ),
      () => {},
      () => {
        cleanupUnconfirmed = true;
      },
    );
  } catch {
    // No replay of a possibly committed write, even after successful cleanup.
  }
  return { draft: result, cleanupUnconfirmed };
}
export async function readTargetComparisonSetup(
  api: Api,
  source: Source,
  expected: Draft,
  current: () => boolean,
) {
  const { session, draft } = await sourceDraft(api, source, current);
  if (!draft || !sameDraft(expected, draft) || !activeWindow(draft.expiresAt))
    throw new Error("Hedef görünüm kaydı değişti. Durumu yenileyin.");
  const policy = comparisonPolicy(
    await api.request(
      "/mvp/v1/visual/targets/comparison-policy?area=" + session.area,
    ),
    session.area,
  );
  if (!current()) throw new Error("Danışmanlık kapatıldı.");
  if (!policy) return { policy: null, receipt: null };
  const receipt = comparisonReceipt(
    session,
    draft.targetPhotoId,
    await api.request(path(session) + "/comparison?area=" + session.area),
  );
  if (
    !current() ||
    Date.parse(receipt.expiresAt) > Date.parse(draft.expiresAt) ||
    (["READY", "RUNNING", "FAILED"].includes(receipt.status) &&
      Date.parse(receipt.expiresAt) >
        Date.now() + policy.retentionHours * 3600000)
  )
    throw new Error("Karşılaştırma izni doğrulanamadı.");
  return { policy, receipt };
}
export async function startTargetComparison(
  api: Api,
  source: Source,
  expected: Draft,
  policy: Policy,
  accepted: boolean,
  current: () => boolean,
) {
  if (!accepted || !current())
    throw new Error("Ayrı karşılaştırma izni gerekli.");
  const fresh = await readTargetComparisonSetup(api, source, expected, current);
  if (
    !samePolicy(policy, fresh.policy) ||
    fresh.receipt?.status !== "NOT_REQUESTED" ||
    !current()
  )
    throw new Error(
      "Karşılaştırma koşulları değişti. Yeni işlem gönderilmedi.",
    );
  const { session } = source;
  const receipt = comparisonReceipt(
    session,
    expected.targetPhotoId,
    await api.request(path(session) + "/comparison", "POST", {
      area: session.area,
      expectedAttempt: session.attempts,
      targetPhotoId: expected.targetPhotoId,
      policyVersion: policy.version,
      acceptedNotice: policy.notice,
      acceptedRetentionHours: policy.retentionHours,
      accepted: true,
    }),
  );
  if (
    !current() ||
    Date.parse(receipt.expiresAt) > Date.parse(expected.expiresAt) ||
    Date.parse(receipt.expiresAt) >
      Date.now() + policy.retentionHours * 3600000 ||
    receipt.status === "NOT_REQUESTED"
  )
    throw new Error("Karşılaştırma sonucu doğrulanamadı. Durumu yenileyin.");
  return receipt;
}

// Both private previews must validate against the same current source and
// distinct target. Merely showing the pair is not an AI comparison.
export async function readTargetPhotoPair(
  api: Api,
  source: Source,
  expected: Draft,
  current: () => boolean,
) {
  const { session, draft } = await sourceDraft(api, source, current);
  if (!draft || !sameDraft(expected, draft) || !current())
    throw new Error("Hedef görünüm kaydı değişti.");
  const rawSource = await api.request<ReportPreview>(
    "/mvp/v1/visual/sessions/" +
      encodeURIComponent(session.id) +
      "/preview?area=" +
      session.area,
  );
  if (!current()) throw new Error("Danışmanlık kapatıldı.");
  const sourceUri = reportPreviewUri(session, rawSource);
  if (!sourceUri) throw new Error("Kaynak fotoğraf doğrulanamadı.");
  const rawTarget = await api.request<ReportPreview>(
    path(session) +
      "/" +
      encodeURIComponent(draft.targetPhotoId) +
      "/preview?area=" +
      session.area,
  );
  const targetUri = desiredLookPreviewUri(
    session,
    draft.targetPhotoId,
    rawTarget,
  );
  if (
    !current() ||
    !targetUri ||
    !activeWindow(rawSource.expiresAt) ||
    Date.parse(rawTarget.expiresAt) > Date.parse(draft.expiresAt)
  )
    throw new Error("Özel fotoğraf çifti doğrulanamadı.");
  return {
    sourceUri,
    targetUri,
    expiresAt: Math.min(
      Date.parse(rawSource.expiresAt),
      Date.parse(rawTarget.expiresAt),
      Date.parse(draft.expiresAt),
      Date.now() + 30000,
    ),
  };
}
