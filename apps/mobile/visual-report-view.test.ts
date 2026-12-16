import { expect, it } from "vitest";
import type { MvpVisualSession } from "@beauty-platform/types";
import { visibleVisualReport } from "./visual-report-view";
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
