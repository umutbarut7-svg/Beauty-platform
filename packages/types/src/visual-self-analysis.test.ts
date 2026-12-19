import { expect, it, vi } from "vitest";
import {
  createVisualSelfSession,
  readSelfSession,
  readVisualSelfSetup,
  submitVisualSelfAttempt,
  verifyVisualCareSuggestion,
} from "./visual-self-analysis.js";
import { VisualAdmission } from "./visual-admission.js";
import { REUSABLE_VISUAL_NOTICE, type MvpVisualSession } from "./mvp-visual.js";
import type { MvpApiClient } from "./mvp-client.js";
const expiry = new Date(Date.now() + 3600000).toISOString();
const policy = {
  version: "self-v1",
  notice: "Fotoğraf danışmanlığı. " + REUSABLE_VISUAL_NOTICE,
  retentionHours: 24,
};
const capability = { area: "HAIR", available: true, policy, reason: "READY" };
const grant = {
  id: "existing-grant",
  area: "HAIR" as const,
  policyVersion: policy.version,
  reusable: true as const,
  expiresAt: expiry,
};
const photo = new Blob([new Uint8Array([255, 216, 255, 0, 0, 0])], {
  type: "image/jpeg",
});
const created: MvpVisualSession = {
  id: "session",
  area: "HAIR",
  attempts: 0,
  status: "CREATED",
  provider: null,
  model: null,
  expiresAt: expiry,
  output: null,
};
const plan: MvpVisualSession = {
  ...created,
  attempts: 1,
  status: "PLAN",
  provider: "OPENAI",
  model: "fixture",
  output: {
    status: "PLAN",
    observations: [],
    questions: [],
    steps: ["Danış"],
    limitations: [],
    searchQuery: "saç bakımı",
  },
};
const input = {
  area: "HAIR" as const,
  policy,
  grant,
  accepted: false,
  photo,
  intent: "Bakım",
  target: "Görünüm",
};
const policyPath = "/mvp/v1/photos/policy?area=HAIR";
const grantPath = "/mvp/v1/photos/consents/current?area=HAIR";
const upload = "/mvp/v1/photos/upload/existing-grant?area=HAIR";
const readPath = "/mvp/v1/visual/sessions/session";
function fixture(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = {
    [policyPath]: capability,
    [grantPath]: { consent: grant },
    [upload]: { id: "photo", area: "HAIR", expiresAt: expiry },
    "/mvp/v1/visual/sessions": created,
    "/mvp/v1/photos/photo/discard-unused": { status: "LINKED" },
    [readPath]: created,
    [readPath + "?area=HAIR"]: created,
    [readPath + "/analyze"]: plan,
    ...overrides,
  };
  const request = vi.fn(
    async (...args: [string, string?, unknown?, unknown?]) => {
      const url = args[0];
      if (!(url in responses)) throw new Error("Unexpected request: " + url);
      const response = responses[url];
      if (response instanceof Error) throw response;
      return response;
    },
  );
  return {
    request,
    api: { request: request as unknown as MvpApiClient["request"] },
  };
}
it("uses an existing purpose-bound grant without asking again; no analysis POST in photo creation", async () => {
  const f = fixture();
  expect((await readVisualSelfSetup(f.api, "HAIR", () => true))?.grant).toEqual(
    grant,
  );
  f.request.mockClear();
  expect(await createVisualSelfSession(f.api, input, () => true)).toEqual({
    state: "CREATED",
    session: created,
    consentId: grant.id,
  });
  expect(f.request.mock.calls.map(([path, method]) => [path, method])).toEqual([
    [policyPath, undefined],
    [grantPath, undefined],
    [upload, "POST"],
    ["/mvp/v1/visual/sessions", "POST"],
  ]);
  expect(
    (f.request.mock.calls[2]?.[2] as FormData).get("photo"),
  ).toBeInstanceOf(Blob);
});
it("blocks a changed notice, revoked grant, missing acceptance and interrupted read before upload", async () => {
  const changed = fixture({
    [policyPath]: { ...capability, policy: { ...policy, notice: "changed" } },
  });
  expect(
    (await createVisualSelfSession(changed.api, input, () => true)).state,
  ).toBe("BLOCKED");
  expect(changed.request).toHaveBeenCalledTimes(1);
  const revoked = fixture({ [grantPath]: { consent: null } });
  expect(
    (await createVisualSelfSession(revoked.api, input, () => true)).state,
  ).toBe("BLOCKED");
  expect(revoked.request).toHaveBeenCalledTimes(2);
  const noGrant = fixture({ [grantPath]: { consent: null } });
  expect(
    (
      await createVisualSelfSession(
        noGrant.api,
        { ...input, grant: null },
        () => true,
      )
    ).state,
  ).toBe("BLOCKED");
  expect(noGrant.request).toHaveBeenCalledTimes(2);
  const closed = fixture();
  expect(
    (
      await createVisualSelfSession(
        closed.api,
        input,
        () => closed.request.mock.calls.length < 2,
      )
    ).state,
  ).toBe("BLOCKED");
  expect(closed.request).toHaveBeenCalledTimes(2);
});
it("an uncertain reusable upload never withdraws earlier photos or retries; known linked photo is preserved", async () => {
  const lostUpload = fixture({ [upload]: new Error("timeout") });
  expect(
    (await createVisualSelfSession(lostUpload.api, input, () => true)).state,
  ).toBe("UNCERTAIN");
  expect(lostUpload.request.mock.calls.map(([url]) => url)).toEqual([
    policyPath,
    grantPath,
    upload,
  ]);
  const lostLink = fixture({ "/mvp/v1/visual/sessions": new Error("timeout") });
  expect(
    (await createVisualSelfSession(lostLink.api, input, () => true)).state,
  ).toBe("UNCERTAIN");
  expect(lostLink.request.mock.calls.map(([url]) => url)).toEqual([
    policyPath,
    grantPath,
    upload,
    "/mvp/v1/visual/sessions",
    "/mvp/v1/photos/photo/discard-unused",
  ]);
});
it("creates a new reviewed grant only after explicit acceptance; a single-use failure revokes that grant only", async () => {
  const singlePolicy = { ...policy, notice: "Tek fotoğraf izni" };
  const single = fixture({
    [policyPath]: { ...capability, policy: singlePolicy },
    "/mvp/v1/photos/consents": {
      id: "new-grant",
      area: "HAIR",
      policyVersion: policy.version,
      expiresAt: expiry,
    },
    "/mvp/v1/photos/upload/new-grant?area=HAIR": new Error("timeout"),
    "/mvp/v1/photos/consents/new-grant/withdraw": {
      status: "REVOKED",
      physicalErasure: "PENDING_WORKER",
    },
  });
  expect(
    (
      await createVisualSelfSession(
        single.api,
        { ...input, policy: singlePolicy, grant: null, accepted: true },
        () => true,
      )
    ).state,
  ).toBe("UNCERTAIN");
  expect(single.request.mock.calls.map(([url]) => url)).toEqual([
    policyPath,
    "/mvp/v1/photos/consents",
    "/mvp/v1/photos/upload/new-grant?area=HAIR",
    "/mvp/v1/photos/consents/new-grant/withdraw",
  ]);
  expect(single.request.mock.calls[1]).toEqual([
    "/mvp/v1/photos/consents",
    "POST",
    {
      policyVersion: singlePolicy.version,
      area: "HAIR",
      accepted: true,
      acceptedNotice: singlePolicy.notice,
      acceptedRetentionHours: singlePolicy.retentionHours,
    },
  ]);
});
it("explicit attempt verifies readiness and same session first; uncertain POST is not replayed", async () => {
  const f = fixture();
  expect(
    await submitVisualSelfAttempt(
      f.api,
      new VisualAdmission(),
      "HAIR",
      created,
      [],
      () => true,
    ),
  ).toEqual({ state: "UPDATED", session: plan });
  expect(f.request.mock.calls.map(([path, method]) => [path, method])).toEqual([
    [policyPath, undefined],
    [readPath, undefined],
    [readPath + "/analyze", "POST"],
  ]);
  const lost = fixture({ [readPath + "/analyze"]: new Error("timeout") });
  expect(
    (
      await submitVisualSelfAttempt(
        lost.api,
        new VisualAdmission(),
        "HAIR",
        created,
        [],
        () => true,
      )
    ).state,
  ).toBe("UNCERTAIN");
  expect(lost.request).toHaveBeenCalledTimes(3);
  const stale = fixture({ [readPath]: plan });
  expect(
    (
      await submitVisualSelfAttempt(
        stale.api,
        new VisualAdmission(),
        "HAIR",
        created,
        [],
        () => true,
      )
    ).state,
  ).toBe("BLOCKED");
  expect(stale.request).toHaveBeenCalledTimes(2);
});
it("resumes only the exact active saved session; no unapproved fields", async () => {
  const fresh = fixture({
    [readPath + "?area=HAIR"]: { ...plan, privatePhotoUrl: "not-visible" },
  });
  expect(await readSelfSession(fresh.api, "HAIR", created, () => true)).toEqual(
    plan,
  );
  const wrong = fixture({
    [readPath + "?area=HAIR"]: { ...plan, id: "other" },
  });
  await expect(
    readSelfSession(wrong.api, "HAIR", created, () => true),
  ).rejects.toThrow();
});

const careSource = {
  area: "HAIR" as const,
  step: "Danış",
  expiresAt: expiry,
  sessionId: plan.id,
  attempts: plan.attempts,
};
it("verifies only the exact owner-scoped plan and selected step before care handoff", async () => {
  const f = fixture({ [readPath + "?area=HAIR"]: plan });
  await expect(
    verifyVisualCareSuggestion(f.api, careSource, () => true),
  ).resolves.toBeUndefined();
  expect(f.request).toHaveBeenCalledExactlyOnceWith(readPath + "?area=HAIR");
});
it("rejects revoked, different attempt, altered expiry and missing source step without a write", async () => {
  for (const changed of [
    created,
    { ...plan, attempts: 2 },
    { ...plan, expiresAt: new Date(Date.parse(expiry) - 60000).toISOString() },
    { ...plan, output: { ...plan.output, steps: ["Başka adım"] } },
    { ...plan, area: "SKIN" },
    new Error("permission revoked"),
  ]) {
    const f = fixture({ [readPath + "?area=HAIR"]: changed });
    await expect(
      verifyVisualCareSuggestion(f.api, careSource, () => true),
    ).rejects.toThrow();
    expect(f.request).toHaveBeenCalledExactlyOnceWith(readPath + "?area=HAIR");
  }
});
it("blocks expired, cancelled or malformed care sources before reading and invalidates a read interrupted in transit", async () => {
  const f = fixture({ [readPath + "?area=HAIR"]: plan });
  await expect(
    verifyVisualCareSuggestion(
      f.api,
      { ...careSource, expiresAt: new Date(Date.now() - 1).toISOString() },
      () => true,
    ),
  ).rejects.toThrow();
  await expect(
    verifyVisualCareSuggestion(
      f.api,
      { ...careSource, step: "x".repeat(221) },
      () => true,
    ),
  ).rejects.toThrow();
  await expect(
    verifyVisualCareSuggestion(f.api, careSource, () => false),
  ).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
  let active = true;
  f.request.mockImplementationOnce(async () => {
    active = false;
    return plan;
  });
  await expect(
    verifyVisualCareSuggestion(f.api, careSource, () => active),
  ).rejects.toThrow();
  expect(f.request).toHaveBeenCalledTimes(1);
});
