import { expect, it, vi } from "vitest";
import {
  readExistingDesiredLook,
  withdrawExistingDesiredLookComparison,
  withdrawExistingDesiredLookPhoto,
} from "./desired-look-read.js";
import {
  DESIRED_LOOK_COMPARISON_NOTICE,
  deriveDesiredLookComparison,
} from "./desired-look-comparison.js";
import { visualFindingFields } from "./visual-findings.js";
import type { MvpApiClient } from "./mvp-client.js";
import type { MvpVisualSession } from "./mvp-visual.js";
const now = Date.parse("2026-12-19T10:00:00Z");
const expiresAt = "2026-12-19T11:00:00Z";
const session: MvpVisualSession = {
  area: "HAIR",
  id: "report",
  attempts: 2,
  status: "PLAN",
  provider: "OPENAI",
  model: "fixture",
  expiresAt,
  output: {
    status: "PLAN",
    observations: [],
    questions: [],
    steps: ["Bakım"],
    searchQuery: "saç bakımı",
    limitations: [],
  },
};
const draft = { targetPhotoId: "target", consentId: "target-grant", expiresAt };
const linked = {
  area: "HAIR",
  sessionId: "report",
  attempts: 2,
  draft,
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
};
const policy = {
  area: "HAIR",
  available: true,
  reason: "COMPARISON_READY_FOR_AUTHORIZATION",
  policy: {
    version: "reviewed",
    notice: DESIRED_LOOK_COMPARISON_NOTICE,
    retentionHours: 1,
  },
};
const values = Object.fromEntries(
  Object.entries(visualFindingFields("HAIR")).map(([key, field]) => [
    key,
    Object.keys(field.values)[0],
  ]),
);
const comparison = deriveDesiredLookComparison("HAIR", {
  area: "HAIR",
  current: values,
  target: values,
});
const receipt = {
  area: "HAIR",
  sessionId: "report",
  attempts: 2,
  targetPhotoId: "target",
  status: "READY",
  expiresAt,
  comparison,
};
const path = "/mvp/v1/visual/sessions/report/target";
const policyPath = "/mvp/v1/visual/targets/comparison-policy?area=HAIR";
function fixture(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = {
    [path + "?area=HAIR"]: linked,
    [policyPath]: policy,
    [path + "/comparison?area=HAIR"]: receipt,
    [path + "/comparison/withdraw"]: {
      status: "REVOKED",
      comparisonOutputCleared: true,
    },
    "/mvp/v1/photos/consents/target-grant/withdraw": {
      status: "REVOKED",
      physicalErasure: "PENDING_WORKER",
    },
    ...overrides,
  };
  const request = vi.fn(async (...args: [string, string?, unknown?]) => {
    const url = args[0];
    if (!(url in responses)) throw new Error("Unexpected request");
    return responses[url];
  });
  return {
    request,
    client: { request: request as unknown as MvpApiClient["request"] },
  };
}
it("reads existing qualitative comparison without creating consent, uploading or invoking AI", async () => {
  const { client, request } = fixture();
  const result = await readExistingDesiredLook(
    client,
    session,
    "self-grant",
    () => true,
    () => now,
  );
  expect(result?.receipt?.comparison).toEqual(comparison);
  expect(request.mock.calls).toEqual([
    [path + "?area=HAIR"],
    [policyPath],
    [path + "/comparison?area=HAIR"],
  ]);
});
it("closed view, unavailable policy, wrong target or invalid expiry never expose findings", async () => {
  const closed = fixture();
  await expect(
    readExistingDesiredLook(
      closed.client,
      session,
      "self-grant",
      () => closed.request.mock.calls.length === 0,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(closed.request).toHaveBeenCalledTimes(1);
  const wrongConsent = fixture({
    [path + "?area=HAIR"]: {
      ...linked,
      draft: { ...draft, consentId: "self-grant" },
    },
  });
  await expect(
    readExistingDesiredLook(
      wrongConsent.client,
      session,
      "self-grant",
      () => true,
      () => now,
    ),
  ).rejects.toThrow();
  expect(wrongConsent.request).toHaveBeenCalledTimes(1);
  const disabled = fixture({ [policyPath]: { ...policy, available: false } });
  await expect(
    readExistingDesiredLook(
      disabled.client,
      session,
      "self-grant",
      () => true,
      () => now,
    ),
  ).resolves.toEqual({ draft, status: "POLICY_REQUIRED", receipt: null });
  expect(disabled.request).toHaveBeenCalledTimes(2);
  for (const invalid of [
    { ...receipt, targetPhotoId: "other" },
    { ...receipt, expiresAt: "2026-12-19T12:00:00Z" },
    { ...receipt, comparison: { ...comparison, score: 90 } },
  ]) {
    const f = fixture({ [path + "/comparison?area=HAIR"]: invalid });
    await expect(
      readExistingDesiredLook(
        f.client,
        session,
        "self-grant",
        () => true,
        () => now,
      ),
    ).resolves.toEqual({ draft, status: "UNAVAILABLE", receipt: null });
  }
});
it("revokes only the exact comparison and confirms removal without touching the linked photo", async () => {
  const f = fixture();
  await expect(
    withdrawExistingDesiredLookComparison(f.client, session, draft, now),
  ).resolves.toBe("REVOKED");
  expect(f.request.mock.calls).toEqual([
    [
      path + "/comparison/withdraw",
      "POST",
      { area: "HAIR", expectedAttempt: 2, targetPhotoId: "target" },
    ],
  ]);
  const bad = fixture({
    [path + "/comparison/withdraw"]: {
      status: "REVOKED",
      comparisonOutputCleared: false,
    },
  });
  await expect(
    withdrawExistingDesiredLookComparison(bad.client, session, draft, now),
  ).rejects.toThrow();
});
it("target photo withdrawal cannot revoke the original self-analysis grant or claim physical deletion", async () => {
  const f = fixture();
  await expect(
    withdrawExistingDesiredLookPhoto(
      f.client,
      session,
      { ...draft, consentId: "self-grant" },
      "self-grant",
      now,
    ),
  ).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
  await expect(
    withdrawExistingDesiredLookPhoto(
      f.client,
      session,
      draft,
      "self-grant",
      now,
    ),
  ).resolves.toEqual({ status: "REVOKED", physicalErasure: "PENDING_WORKER" });
  expect(f.request.mock.calls).toEqual([
    ["/mvp/v1/photos/consents/target-grant/withdraw", "POST"],
  ]);
  const bad = fixture({
    "/mvp/v1/photos/consents/target-grant/withdraw": { status: "OK" },
  });
  await expect(
    withdrawExistingDesiredLookPhoto(
      bad.client,
      session,
      draft,
      "self-grant",
      now,
    ),
  ).rejects.toThrow();
});
