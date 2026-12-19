import { expect, it, vi } from "vitest";
import {
  createTargetDraft,
  readTargetCreationSetup,
  readTargetPhotoPair,
  readTargetComparisonSetup,
  startTargetComparison,
} from "./desired-look-write.js";
import { DESIRED_LOOK_NOTICE, type MvpVisualSession } from "./mvp-visual.js";
import { DESIRED_LOOK_COMPARISON_NOTICE } from "./desired-look-comparison.js";
import type { MvpApiClient } from "./mvp-client.js";

const expiresAt = new Date(Date.now() + 3600000).toISOString();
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
const source = { session, consentId: "source-grant" };
const draft = {
  targetPhotoId: "target-photo",
  consentId: "target-grant",
  expiresAt,
};
const linked = {
  area: "HAIR",
  sessionId: "report",
  attempts: 2,
  draft,
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
};
const policy = {
  version: "target-v1",
  notice: DESIRED_LOOK_NOTICE,
  retentionHours: 24,
};
const comparisonPolicy = {
  version: "comparison-v1",
  notice: DESIRED_LOOK_COMPARISON_NOTICE,
  retentionHours: 24,
};
const photo = new Blob([new Uint8Array([255, 216, 255, 0, 0, 0])], {
  type: "image/jpeg",
});
const input = { policy, photo, rightsConfirmed: true, accepted: true };
const base = "/mvp/v1/visual/sessions/report";
const target = base + "/target";
const grantPath = "/mvp/v1/visual/targets/consents";
const uploadPath = "/mvp/v1/visual/targets/upload/target-grant?area=HAIR";
const withdrawalPath = "/mvp/v1/photos/consents/target-grant/withdraw";
const policyPath = "/mvp/v1/visual/targets/policy?area=HAIR";
const compPolicyPath = "/mvp/v1/visual/targets/comparison-policy?area=HAIR";
const notRequested = {
  area: "HAIR",
  sessionId: "report",
  attempts: 2,
  targetPhotoId: "target-photo",
  status: "NOT_REQUESTED",
  expiresAt,
  comparison: null,
};
const targetCapability = {
  area: "HAIR",
  purpose: "DESIRED_LOOK",
  available: true,
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
  policy,
};
function fixture(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = {
    [base + "?area=HAIR"]: session,
    [target + "?area=HAIR"]: { ...linked, draft: null },
    [policyPath]: targetCapability,
    [grantPath]: {
      id: "target-grant",
      area: "HAIR",
      purpose: "DESIRED_LOOK",
      policyVersion: policy.version,
      expiresAt,
    },
    [uploadPath]: {
      id: "target-photo",
      area: "HAIR",
      purpose: "DESIRED_LOOK",
      expiresAt,
    },
    [target]: linked,
    [withdrawalPath]: { status: "REVOKED", physicalErasure: "PENDING_WORKER" },
    [compPolicyPath]: {
      area: "HAIR",
      available: true,
      reason: "COMPARISON_READY_FOR_AUTHORIZATION",
      policy: comparisonPolicy,
    },
    [target + "/comparison?area=HAIR"]: notRequested,
    [target + "/comparison"]: { ...notRequested, status: "RUNNING" },
    ...overrides,
  };
  const request = vi.fn(
    async (...args: [string, string?, unknown?, unknown?]) => {
      const value = responses[args[0]];
      if (value instanceof Error) throw value;
      if (value === undefined)
        throw new Error("Unexpected request: " + args[0]);
      return value;
    },
  );
  return {
    request,
    api: { request: request as unknown as MvpApiClient["request"] },
  };
}

it("reads the current source and the separate purpose before any write, and does not replace an existing target", async () => {
  const f = fixture();
  expect(await readTargetCreationSetup(f.api, source, () => true)).toEqual({
    draft: null,
    policy,
  });
  expect(f.request.mock.calls).toEqual([
    [base + "?area=HAIR"],
    [target + "?area=HAIR"],
    [policyPath],
  ]);
  const linkedFixture = fixture({ [target + "?area=HAIR"]: linked });
  await expect(
    createTargetDraft(linkedFixture.api, source, input, () => true),
  ).rejects.toThrow();
  expect(
    linkedFixture.request.mock.calls.every((args) => args.length === 1),
  ).toBe(true);
});
it("creates one new target-only grant, JPEG and exact attempt link without AI comparison or source changes", async () => {
  const f = fixture();
  expect(await createTargetDraft(f.api, source, input, () => true)).toEqual({
    draft,
    cleanupUnconfirmed: false,
  });
  expect(f.request.mock.calls.map((args) => args[0])).toEqual([
    base + "?area=HAIR",
    target + "?area=HAIR",
    policyPath,
    grantPath,
    uploadPath,
    target,
  ]);
  expect(f.request.mock.calls[3]).toEqual([
    grantPath,
    "POST",
    {
      area: "HAIR",
      policyVersion: policy.version,
      acceptedNotice: policy.notice,
      acceptedRetentionHours: policy.retentionHours,
      accepted: true,
      rightsConfirmed: true,
    },
  ]);
  expect(f.request.mock.calls[4]?.[2]).toBeInstanceOf(FormData);
  expect(f.request.mock.calls[5]).toEqual([
    target,
    "POST",
    { area: "HAIR", expectedAttempt: 2, targetPhotoId: "target-photo" },
  ]);
});
it("blocks rights or changed policy, source scope confusion and changed attempt before obtaining a grant", async () => {
  const f = fixture();
  await expect(
    createTargetDraft(
      f.api,
      source,
      { ...input, rightsConfirmed: false },
      () => true,
    ),
  ).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
  const changed = fixture({
    [policyPath]: { ...targetCapability, policy: { ...policy, version: "v2" } },
  });
  await expect(
    createTargetDraft(changed.api, source, input, () => true),
  ).rejects.toThrow();
  const wrong = fixture({
    [target + "?area=HAIR"]: {
      ...linked,
      draft: { ...draft, consentId: "source-grant" },
    },
  });
  await expect(
    createTargetDraft(wrong.api, source, input, () => true),
  ).rejects.toThrow();
  const attempt = fixture({
    [base + "?area=HAIR"]: { ...session, attempts: 3 },
  });
  await expect(
    createTargetDraft(attempt.api, source, input, () => true),
  ).rejects.toThrow();
  for (const x of [changed, wrong, attempt])
    expect(x.request.mock.calls.every((args) => args.length === 1)).toBe(true);
});
it("a lost link response withdraws only the validated new target grant, with no replay; uncertain cleanup is surfaced", async () => {
  for (const cleanupUnconfirmed of [false, true]) {
    const f = fixture({
      [target]: new Error("lost response"),
      ...(cleanupUnconfirmed
        ? { [withdrawalPath]: new Error("lost cleanup") }
        : {}),
    });
    expect(await createTargetDraft(f.api, source, input, () => true)).toEqual({
      draft: null,
      cleanupUnconfirmed,
    });
    expect(
      f.request.mock.calls
        .filter((args) => args[1] === "POST")
        .map((args) => args[0]),
    ).toEqual([grantPath, uploadPath, target, withdrawalPath]);
  }
});
it("comparison reads the exact pair and fresh policy, and starts only after separate acceptance", async () => {
  const f = fixture({ [target + "?area=HAIR"]: linked });
  expect(
    await readTargetComparisonSetup(f.api, source, draft, () => true),
  ).toMatchObject({
    policy: comparisonPolicy,
    receipt: { status: "NOT_REQUESTED" },
  });
  expect(f.request.mock.calls.every((args) => args.length === 1)).toBe(true);
  await expect(
    startTargetComparison(
      f.api,
      source,
      draft,
      comparisonPolicy,
      false,
      () => true,
    ),
  ).rejects.toThrow();
  expect(
    await startTargetComparison(
      f.api,
      source,
      draft,
      comparisonPolicy,
      true,
      () => true,
    ),
  ).toMatchObject({ status: "RUNNING" });
  expect(f.request.mock.calls.filter((args) => args[1] === "POST")).toEqual([
    [
      target + "/comparison",
      "POST",
      {
        area: "HAIR",
        expectedAttempt: 2,
        targetPhotoId: "target-photo",
        policyVersion: comparisonPolicy.version,
        acceptedNotice: comparisonPolicy.notice,
        acceptedRetentionHours: comparisonPolicy.retentionHours,
        accepted: true,
      },
    ],
  ]);
});
it("blocks previously requested comparisons and does not repeat an ambiguous provider request", async () => {
  const running = fixture({
    [target + "?area=HAIR"]: linked,
    [target + "/comparison?area=HAIR"]: { ...notRequested, status: "RUNNING" },
  });
  await expect(
    startTargetComparison(
      running.api,
      source,
      draft,
      comparisonPolicy,
      true,
      () => true,
    ),
  ).rejects.toThrow();
  expect(running.request.mock.calls.every((args) => args.length === 1)).toBe(
    true,
  );
  const lost = fixture({
    [target + "?area=HAIR"]: linked,
    [target + "/comparison"]: new Error("lost"),
  });
  await expect(
    startTargetComparison(
      lost.api,
      source,
      draft,
      comparisonPolicy,
      true,
      () => true,
    ),
  ).rejects.toThrow();
  expect(
    lost.request.mock.calls.filter((args) => args[1] === "POST"),
  ).toHaveLength(1);
});

it("shows the exact independent private photo pair only when both receipts pass, without any writes", async () => {
  const photoReceipt = {
    area: "HAIR",
    sessionId: "report",
    attempts: 2,
    expiresAt,
    jpeg: "/9j/AAAA",
  };
  const sourcePath = base + "/preview?area=HAIR";
  const targetPath = target + "/target-photo/preview?area=HAIR";
  const targetReceipt = {
    ...photoReceipt,
    targetPhotoId: "target-photo",
    comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
    jpeg: "/9j/BBBB",
  };
  const f = fixture({
    [target + "?area=HAIR"]: linked,
    [sourcePath]: photoReceipt,
    [targetPath]: targetReceipt,
  });
  expect(
    await readTargetPhotoPair(f.api, source, draft, () => true),
  ).toMatchObject({
    sourceUri: "data:image/jpeg;base64,/9j/AAAA",
    targetUri: "data:image/jpeg;base64,/9j/BBBB",
  });
  expect(f.request.mock.calls.every((args) => args.length === 1)).toBe(true);
  const wrong = fixture({
    [target + "?area=HAIR"]: linked,
    [sourcePath]: photoReceipt,
    [targetPath]: { ...targetReceipt, targetPhotoId: "foreign" },
  });
  await expect(
    readTargetPhotoPair(wrong.api, source, draft, () => true),
  ).rejects.toThrow();
});
