import { expect, it } from "vitest";
import type {
  MvpVisualSession,
  MvpVisualSessionSummary,
} from "@beauty-platform/types";
import { liveReportActions } from "./visual-live-report";

const now = Date.parse("2026-01-01T00:00:00Z");
const expiresAt = "2026-01-02T00:00:00Z";
const session: MvpVisualSession = {
  id: "self",
  area: "HAIR",
  status: "PLAN",
  attempts: 1,
  provider: "OPENAI",
  model: "synthetic",
  expiresAt,
  output: {
    status: "PLAN",
    observations: ["Visible observation"],
    questions: [],
    steps: ["Care"],
    searchQuery: "saç bakımı",
    limitations: ["Synthetic"],
  },
};
const summary: MvpVisualSessionSummary = {
  id: session.id,
  area: session.area,
  status: "PLAN",
  expiresAt,
  createdAt: "2025-12-31T00:00:00Z",
  intent: "Synthetic",
  target: "Synthetic",
  consentId: "self-grant",
};
it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "opens directory and exact target source directly from a valid live %s report",
  (area) => {
    const report = { ...session, area };
    expect(
      liveReportActions(report, area, false, [{ ...summary, area }], now),
    ).toEqual({ session: report, sourceConsentId: "self-grant" });
  },
);
it("never offers private actions on uncertain, expired or invalid reports", () => {
  expect(liveReportActions(session, "HAIR", true, [summary], now)).toBeNull();
  expect(
    liveReportActions(session, "HAIR", false, [summary], Date.parse(expiresAt)),
  ).toBeNull();
  expect(liveReportActions(session, "SKIN", false, [summary], now)).toBeNull();
  expect(
    liveReportActions(
      { ...session, status: "RUNNING" },
      "HAIR",
      false,
      [summary],
      now,
    ),
  ).toBeNull();
});
it("does not infer target consent from missing, wrong, stale, or invalid history", () => {
  for (const items of [
    null,
    [],
    [{ ...summary, id: "another" }],
    [{ ...summary, area: "NAIL" as const }],
    [{ ...summary, status: "RUNNING" }],
    [{ ...summary, expiresAt: "2026-01-01T01:00:00Z" }],
    [{ ...summary, consentId: "wrong/grant" }],
  ]) {
    expect(liveReportActions(session, "HAIR", false, items, now)).toEqual({
      session,
      sourceConsentId: undefined,
    });
  }
});
