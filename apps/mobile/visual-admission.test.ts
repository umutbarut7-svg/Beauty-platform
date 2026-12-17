import { expect, it, vi } from "vitest";
import { VisualAdmission } from "./visual-admission";
import type { MvpVisualSession, MvpApiClient } from "@beauty-platform/types";
const session: MvpVisualSession = {
  id: "test",
  area: "HAIR",
  status: "CREATED",
  attempts: 0,
  expiresAt: "2099-01-01T00:00:00Z",
  model: null,
  provider: null,
  output: null,
};
const policy = {
  area: "HAIR",
  available: true,
  policy: { version: "1", notice: "Test", retentionHours: 1 },
};
it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "rechecks %s and holds a single lock until submit finishes",
  async (area) => {
    const gate = new VisualAdmission();
    const snapshot = { ...session, area };
    const request = vi
      .fn()
      .mockResolvedValueOnce({ ...policy, area })
      .mockResolvedValueOnce(snapshot);
    const submit = vi.fn(async () => {
      await press();
    });
    async function press(): Promise<void> {
      await gate.run({ request }, area, snapshot, [], () => true, submit);
    }
    await Promise.all([press(), press()]);
    expect(request.mock.calls).toEqual([
      ["/mvp/v1/photos/policy?area=" + area],
      [
        "/mvp/v1/visual/sessions/test" +
          (area === "HAIR" ? "" : "?area=" + area),
      ],
    ]);
    expect(submit).toHaveBeenCalledTimes(1);
  },
);
it("blocks on a disabled budget, mismatched area, backgrounding or a competing attempt", async () => {
  const gate = new VisualAdmission();
  const submit = vi.fn();
  const run = (request: MvpApiClient["request"], current = () => true) =>
    gate.run({ request }, session.area, session, [], current, submit);
  const closed = vi.fn().mockResolvedValue({
    area: "HAIR",
    available: false,
    policy: null,
    reason: "AI_COST_ADMISSION_REQUIRED",
  });
  expect(await run(closed)).toContain("bütçe");
  expect(closed).toHaveBeenCalledTimes(1);
  await run(vi.fn().mockResolvedValue({ ...policy, area: "NAIL" }));
  let active = true;
  await run(
    vi
      .fn()
      .mockResolvedValueOnce(policy)
      .mockImplementationOnce(async () => {
        active = false;
        return session;
      }),
    () => active,
  );
  for (const change of [
    { area: "SKIN" },
    { id: "other" },
    { attempts: 1, status: "FAILED" },
    { expiresAt: "2000-01-01T00:00:00Z" },
  ]) {
    await run(
      vi
        .fn()
        .mockResolvedValueOnce(policy)
        .mockResolvedValueOnce({ ...session, ...change }),
    );
  }
  await expect(
    run(vi.fn().mockRejectedValue(new Error("offline"))),
  ).rejects.toThrow("offline");
  expect(submit).not.toHaveBeenCalled();
  await run(
    vi.fn().mockResolvedValueOnce(policy).mockResolvedValueOnce(session),
  );
  expect(submit).toHaveBeenCalledTimes(1);
});
