import { expect, it, vi } from "vitest";
import {
  readCarePlans,
  parseCarePlans,
  saveCarePlan,
  changeCareCompletion,
  removeCarePlan,
  validCareConsent,
} from "./private-care.js";
import type { MvpApiClient } from "./mvp-client.js";
const rev = "00000000-0000-4000-8000-000000000000",
  next = "00000000-0000-4000-8000-000000000001";
const row = {
  area: "hair",
  revision: rev,
  notice: "care-v1",
  goal: "Sentetik hedef",
  step: "Sentetik bakım adımı",
  date: "2026-01-31",
  interval: -1,
  remind: true,
  completed: [],
};
function fixture(response: unknown) {
  const request = vi.fn().mockResolvedValue(response);
  return { request, api: { request } as Pick<MvpApiClient, "request"> };
}
it("projects a unique scoped private calendar and preserves only current purpose consent", async () => {
  const f = fixture([{ ...row, ownerId: "private", photo: "private" }]);
  const plans = await readCarePlans(f.api);
  expect(plans.hair).not.toHaveProperty("ownerId");
  expect(plans.hair).not.toHaveProperty("photo");
  expect(validCareConsent(plans.hair)).toBe(true);
  expect(
    validCareConsent(parseCarePlans([{ ...row, notice: "old-version" }]).hair),
  ).toBe(false);
  expect(
    validCareConsent(parseCarePlans([{ ...row, notice: undefined }]).hair),
  ).toBe(false);
  expect(f.request).toHaveBeenCalledExactlyOnceWith("/mvp/v1/private-care");
  for (const invalid of [
    [row, row],
    [{ ...row, area: "foreign" }],
    [{ ...row, revision: "wrong" }],
    [{ ...row, date: "2026-02-31" }],
    [{ ...row, completed: ["2026-01-31", "2026-01-31"] }],
  ])
    expect(() => parseCarePlans(invalid)).toThrow();
});
it("requires a new purpose acceptance but does not repeat an existing exact-version grant", async () => {
  const prior = parseCarePlans([row]).hair!;
  const draft = { ...prior, step: "Yeni sentetik adım" };
  const f = fixture([{ ...row, revision: next, step: draft.step }]);
  await saveCarePlan(f.api, "hair", prior, draft, false, "2026-02-01");
  expect(f.request).toHaveBeenCalledExactlyOnceWith(
    "/mvp/v1/private-care/save",
    "POST",
    {
      area: "hair",
      revision: rev,
      goal: draft.goal,
      step: draft.step,
      date: draft.date,
      interval: -1,
      remind: true,
      accepted: true,
      notice: "care-v1",
    },
  );
  const missing = fixture([]);
  await expect(
    saveCarePlan(
      missing.api,
      "hair",
      undefined,
      { ...draft, date: "2026-03-01" },
      false,
      "2026-02-01",
    ),
  ).rejects.toThrow();
  await expect(
    saveCarePlan(
      missing.api,
      "hair",
      { ...prior, notice: "old" },
      draft,
      false,
      "2026-02-01",
    ),
  ).rejects.toThrow();
  expect(missing.request).not.toHaveBeenCalled();
  const create = fixture([{ ...row, revision: next, date: "2026-03-01" }]);
  await expect(
    saveCarePlan(
      create.api,
      "hair",
      undefined,
      { ...prior, date: "2026-03-01" },
      true,
      "2026-02-01",
    ),
  ).resolves.toHaveProperty("hair");
});
it("requires the exact revised saved plan and does not replay a lost write", async () => {
  const prior = parseCarePlans([row]).hair!;
  const stale = fixture([row]);
  await expect(
    saveCarePlan(
      stale.api,
      "hair",
      prior,
      { ...prior, step: "Changed" },
      false,
      "2026-02-01",
    ),
  ).rejects.toThrow();
  expect(stale.request).toHaveBeenCalledTimes(1);
  const lost = fixture([]);
  lost.request.mockRejectedValueOnce(new Error("lost response"));
  await expect(
    saveCarePlan(
      lost.api,
      "hair",
      prior,
      { ...prior, step: "Changed" },
      false,
      "2026-02-01",
    ),
  ).rejects.toThrow("lost response");
  expect(lost.request).toHaveBeenCalledTimes(1);
});
it("completes only real scheduled civil days, checks revised receipt and supports separate undo", async () => {
  const prior = parseCarePlans([row]).hair!;
  const f = fixture([{ ...row, revision: next, completed: ["2026-02-28"] }]);
  await expect(
    changeCareCompletion(
      f.api,
      "hair",
      prior,
      "2026-02-27",
      true,
      "2026-03-01",
    ),
  ).rejects.toThrow();
  expect(f.request).not.toHaveBeenCalled();
  const result = await changeCareCompletion(
    f.api,
    "hair",
    prior,
    "2026-02-28",
    true,
    "2026-03-01",
  );
  expect(result.hair?.completed).toEqual(["2026-02-28"]);
  const undo = fixture([{ ...row, revision: rev, completed: [] }]);
  const after = await changeCareCompletion(
    undo.api,
    "hair",
    result.hair!,
    "2026-02-28",
    false,
    "2026-03-01",
  );
  expect(after.hair?.completed).toEqual([]);
  expect(undo.request).toHaveBeenCalledExactlyOnceWith(
    "/mvp/v1/private-care/progress",
    "POST",
    { area: "hair", revision: next, day: "2026-02-28", done: false },
  );
});
it("requires a removal receipt with the selected plan absent, leaving other areas intact", async () => {
  const prior = parseCarePlans([row]).hair!;
  const f = fixture([{ ...row, area: "skin", revision: next }]);
  const remaining = await removeCarePlan(f.api, "hair", prior);
  expect(remaining.hair).toBeUndefined();
  expect(remaining.skin).toBeDefined();
  expect(f.request).toHaveBeenCalledExactlyOnceWith(
    "/mvp/v1/private-care/remove",
    "POST",
    { area: "hair", revision: rev },
  );
  const stale = fixture([row]);
  await expect(removeCarePlan(stale.api, "hair", prior)).rejects.toThrow();
});

it("sends only the exact chosen report source in the care write; manual writes and responses carry no private source", async () => {
  const prior = parseCarePlans([row]).hair!;
  const source = {
    area: "HAIR" as const,
    sessionId: "owned-report",
    attempts: 1,
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    step: "Önerilen sentetik adım",
    privatePhoto: "not-to-be-sent",
  };
  const f = fixture([{ ...row, revision: next, source }]);
  const result = await saveCarePlan(
    f.api,
    "hair",
    prior,
    prior,
    false,
    "2026-02-01",
    source,
  );
  expect(f.request.mock.calls[0]?.[2]).toMatchObject({
    source: {
      area: source.area,
      sessionId: source.sessionId,
      attempts: source.attempts,
      expiresAt: source.expiresAt,
      step: source.step,
    },
  });
  expect(f.request.mock.calls[0]?.[2].source).not.toHaveProperty(
    "privatePhoto",
  );
  expect(result.hair).not.toHaveProperty("source");
  const rejected = fixture([]);
  await expect(
    saveCarePlan(rejected.api, "hair", prior, prior, false, "2026-02-01", {
      ...source,
      area: "NAIL",
    }),
  ).rejects.toThrow();
  await expect(
    saveCarePlan(rejected.api, "hair", prior, prior, false, "2026-02-01", {
      ...source,
      expiresAt: new Date(Date.now() - 1).toISOString(),
    }),
  ).rejects.toThrow();
  expect(rejected.request).not.toHaveBeenCalled();
});
