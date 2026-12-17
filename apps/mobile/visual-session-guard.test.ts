import { expect, it } from "vitest";
import type { MvpVisualSession } from "@beauty-platform/types";
import { activeWindow, canAnalyze, validSession } from "./visual-session-guard";
const now = Date.parse("2026-01-01T00:00:00Z");
const initial: MvpVisualSession = {
  id: "session",
  area: "HAIR",
  status: "CREATED",
  attempts: 0,
  model: null,
  provider: null,
  output: null,
  expiresAt: "2026-01-01T01:00:00Z",
};
it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "bounds %s analysis to its own session, consent window and attempt limit",
  (area) => {
    const start = { ...initial, area };
    expect(canAnalyze(start, area, [], now)).toBe(true);
    const running = { ...start, status: "RUNNING", attempts: 1 };
    expect(validSession(running, area, start, now)).toBe(true);
    expect(canAnalyze(running, area, [], now)).toBe(false);
    expect(validSession({ ...running, id: "other" }, area, start, now)).toBe(
      false,
    );
    expect(
      validSession(
        { ...running, expiresAt: "2026-01-01T01:00:01Z" },
        area,
        start,
        now,
      ),
    ).toBe(false);
    expect(validSession(start, area, running, now)).toBe(false);
    expect(
      validSession(start, area === "NAIL" ? "SKIN" : "NAIL", undefined, now),
    ).toBe(false);
    expect(
      canAnalyze({ ...running, status: "FAILED", attempts: 3 }, area, [], now),
    ).toBe(false);
    expect(canAnalyze(start, area, [], Date.parse(start.expiresAt))).toBe(
      false,
    );
  },
);
it("requires all clarification responses and rejects an invalid expiry", () => {
  const waiting = {
    ...initial,
    status: "NEEDS_INFORMATION",
    attempts: 1,
    output: {
      status: "NEEDS_INFORMATION" as const,
      questions: ["A", "B"],
      steps: [],
      observations: [],
      limitations: [],
      searchQuery: "",
    },
  };
  for (const answers of [
    ["a"],
    [" ", "b"],
    ["a", "b", "c"],
    ["a", "x".repeat(501)],
  ])
    expect(canAnalyze(waiting, "HAIR", answers, now)).toBe(false);
  expect(canAnalyze(waiting, "HAIR", ["a", "b"], now)).toBe(true);
  expect(activeWindow("2026-02-01", now)).toBe(false);
  expect(activeWindow(null, now)).toBe(false);
});
