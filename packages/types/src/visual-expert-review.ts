import type { MvpApiClient } from "./mvp-client.js";
import type { VisualArea } from "./mvp-visual.js";
import type { VisualFindings } from "./visual-findings.js";

// This permission never authorizes a photograph, target image, a medical
// assessment, or another recipient. The server binds the actual assigned user.
export const EXPERT_REVIEW_POLICY_VERSION = "visual-expert-review-v2";
export const EXPERT_REVIEW_NOTICE =
  "Seçtiğim görsel AI raporunun ekranda gösterilen metinsel ve alan bazlı görsel bulguları, önerileri ve sınırlamaları yalnızca bu randevuya atanmış uzmanla, raporun geçerlilik süresi boyunca paylaşılır. Fotoğraflarım ve diğer kayıtlarım paylaşılmaz. İznimi istediğim zaman geri çekebilirim. Uzman notları orijinal AI raporundan ayrı tutulur; tıbbi uygunluk veya sonuç garantisi değildir.";
export const EXPERT_REVIEW_KINDS = [
  "REVIEWED",
  "CORRECTION",
  "RECOMMENDATION",
  "APPROVED",
] as const;
export type ExpertReviewKind = (typeof EXPERT_REVIEW_KINDS)[number];
export const expertReviewLabels: Record<ExpertReviewKind, string> = {
  REVIEWED: "Uzman incelemesi",
  CORRECTION: "Uzman düzeltmesi",
  RECOMMENDATION: "Uzman önerisi",
  APPROVED: "Kozmetik bakım önerisi onayı",
};
export type ExpertReview = {
  id: string;
  ordinal: number;
  kind: ExpertReviewKind;
  note: string;
  createdAt: string;
};
export type ExpertReportText = {
  observations: string[];
  steps: string[];
  limitations: string[];
  findings?: VisualFindings;
};
export type ExpertReviewShare = {
  id: string;
  area: VisualArea;
  businessId: string;
  appointmentId: string;
  serviceName: string;
  recipientId: string;
  recipientName: string;
  acceptedAt: string;
  expiresAt: string;
  revokedAt: string | null;
  sharingActive: boolean;
  sourceReportId?: string;
  report: ExpertReportText | null;
  reviews: ExpertReview[];
};
export type ExpertShareOptions = {
  recipientId: string;
  recipientName: string;
  serviceName: string;
  reports: Array<{
    analysisId: string;
    area: VisualArea;
    sourceFingerprint: string;
    // Optional only for backwards compatibility with an older API. When
    // present this is the current exact appointment/recipient/source grant.
    alreadyShared?: boolean;
    createdAt: string;
    expiresAt: string;
    report: ExpertReportText;
  }>;
};
// An independently refreshed share-options response is authoritative even
// if the locally opened appointment history has become stale on another device.
export function hasCurrentExpertShare(
  options: ExpertShareOptions | null,
  report: ExpertShareOptions["reports"][number] | undefined,
  history: ExpertReviewShare[] | null,
) {
  if (!options || !report) return false;
  if (typeof report.alreadyShared === "boolean") return report.alreadyShared;
  return !!history?.some(
    (item) =>
      item.sharingActive &&
      item.report &&
      item.sourceReportId === report.analysisId &&
      item.area === report.area &&
      item.recipientId === options.recipientId,
  );
}

export type ExpertReviewPage = {
  items: ExpertReviewShare[];
  nextCursor: string | null;
};
export function expertReviewClient(api: MvpApiClient) {
  const base = "/mvp/v1/expert-reviews";
  const appointment = (businessId: string, appointmentId: string) =>
    `${base}/appointments/${encodeURIComponent(businessId)}/${encodeURIComponent(appointmentId)}`;
  const query = (values: Record<string, string | undefined>) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values))
      if (value !== undefined) params.set(key, value);
    const suffix = params.toString();
    return suffix ? "?" + suffix : "";
  };
  return {
    mine: (businessId?: string, appointmentId?: string, after?: string) =>
      api.request<ExpertReviewPage>(
        base + "/mine" + query({ businessId, appointmentId, after }),
      ),
    options: (businessId: string, appointmentId: string) =>
      api.request<ExpertShareOptions>(
        appointment(businessId, appointmentId) + "/share-options",
      ),
    share: (
      businessId: string,
      appointmentId: string,
      input: {
        analysisId: string;
        area: VisualArea;
        requestId: string;
        expectedRecipientId: string;
        sourceFingerprint: string;
      },
    ) =>
      api.request<ExpertReviewShare>(
        appointment(businessId, appointmentId) + "/share",
        "POST",
        {
          ...input,
          accepted: true,
          policyVersion: EXPERT_REVIEW_POLICY_VERSION,
        },
      ),
    revoke: (shareId: string) =>
      api.request<{ revoked: true }>(
        `${base}/mine/${encodeURIComponent(shareId)}/withdraw`,
        "POST",
      ),
    assigned: (businessId: string, appointmentId: string) =>
      api.request<ExpertReviewPage>(appointment(businessId, appointmentId)),
    append: (
      businessId: string,
      appointmentId: string,
      shareId: string,
      input: { kind: ExpertReviewKind; note: string; requestId: string },
    ) =>
      api.request<ExpertReview>(
        appointment(businessId, appointmentId) +
          "/" +
          encodeURIComponent(shareId),
        "POST",
        input,
      ),
  };
}
