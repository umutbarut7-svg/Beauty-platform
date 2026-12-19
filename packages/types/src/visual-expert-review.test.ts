import { expect, it, vi } from "vitest";
import {
  EXPERT_REVIEW_NOTICE,
  EXPERT_REVIEW_POLICY_VERSION,
  expertReviewClient,
  expertReviewLabels,
} from "./visual-expert-review.js";
import type { MvpApiClient } from "./mvp-client.js";

it("binds the explicit share purpose to the selected report and recipient without sending images", async () => {
  const request = vi.fn().mockResolvedValue({});
  const client = expertReviewClient({ request } as unknown as MvpApiClient);
  const input = {
    analysisId: "report",
    area: "HAIR" as const,
    requestId: "retry-key",
    expectedRecipientId: "a".repeat(64),
    sourceFingerprint: "b".repeat(64),
  };
  await client.share("business", "appointment", input);
  expect(request).toHaveBeenCalledWith(
    "/mvp/v1/expert-reviews/appointments/business/appointment/share",
    "POST",
    {
      ...input,
      accepted: true,
      policyVersion: EXPERT_REVIEW_POLICY_VERSION,
    },
  );
  expect(EXPERT_REVIEW_NOTICE).toContain(
    "Fotoğraflarım ve diğer kayıtlarım paylaşılmaz",
  );
  expect(expertReviewLabels.APPROVED).toContain("Kozmetik");
});

it("uses owner-scoped history and grant-specific withdrawal rather than deleting the original analysis", async () => {
  const request = vi.fn().mockResolvedValue({});
  const client = expertReviewClient({ request } as unknown as MvpApiClient);
  await client.mine("business", "appointment", "cursor");
  expect(request).toHaveBeenLastCalledWith(
    "/mvp/v1/expert-reviews/mine?businessId=business&appointmentId=appointment&after=cursor",
  );
  await client.revoke("grant");
  expect(request).toHaveBeenLastCalledWith(
    "/mvp/v1/expert-reviews/mine/grant/withdraw",
    "POST",
  );
  await client.append("business", "appointment", "grant", {
    kind: "CORRECTION",
    note: "Synthetic note",
    requestId: "key",
  });
  expect(request).toHaveBeenLastCalledWith(
    "/mvp/v1/expert-reviews/appointments/business/appointment/grant",
    "POST",
    { kind: "CORRECTION", note: "Synthetic note", requestId: "key" },
  );
});
