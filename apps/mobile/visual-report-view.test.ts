import { expect, it, vi } from "vitest";
import type { MvpVisualSession } from "@beauty-platform/types";
import { readAreaReadiness, visibleVisualReport } from "./visual-report-view";
const report: NonNullable<MvpVisualSession["output"]> = {
  status: "PLAN",
  observations: ["Görsel gözlem"],
  questions: [],
  steps: ["Uzmanla değerlendir"],
  searchQuery: "saç bakımı",
  limitations: ["Işık koşulu sınırlayıcı"],
};
const session: MvpVisualSession = {
  area: "HAIR",
  id: "s",
  status: "PLAN",
  attempts: 1,
  expiresAt: "2026-12-16T20:00:00Z",
  provider: "OPENAI",
  model: "model",
  output: report,
};
const now = Date.parse("2026-12-16T19:00:00Z");
it("displays the actual report and limitations only for the current matching, unexpired session", () => {
  expect(visibleVisualReport(session, now)).toBe(report);
  expect(visibleVisualReport({ ...session, area: "SKIN" }, now)).toBeNull();
  expect(
    visibleVisualReport({ ...session, status: "NEEDS_INFORMATION" }, now),
  ).toBeNull();
  expect(
    visibleVisualReport({ ...session, status: "REVOKED" }, now),
  ).toBeNull();
  expect(
    visibleVisualReport(session, Date.parse(session.expiresAt)),
  ).toBeNull();
  expect(
    visibleVisualReport({ ...session, expiresAt: "invalid" }, now),
  ).toBeNull();
});

it("reads all three independent policy states in one non-writing request and fails closed", async () => {
  const hair = {
    area: "HAIR",
    available: true,
    policy: { version: "reviewed", notice: "İzin", retentionHours: 1 },
  };
  const skin = { area: "SKIN", available: false, policy: null };
  const nail = { area: "NAIL", available: true, policy: null };
  const request = vi
    .fn()
    .mockResolvedValueOnce({ items: [nail, hair, skin] })
    .mockResolvedValueOnce({ items: [hair, hair, skin] })
    .mockResolvedValueOnce({ items: [hair, skin] });
  expect(await readAreaReadiness({ request })).toMatchObject({
    HAIR: { available: true, policy: { version: "reviewed" } },
    SKIN: { available: false, policy: null },
    NAIL: { available: false, policy: null },
  });
  expect(request.mock.calls[0]).toEqual(["/mvp/v1/photos/policies"]);
  await expect(readAreaReadiness({ request })).rejects.toThrow();
  await expect(readAreaReadiness({ request })).rejects.toThrow();
});
