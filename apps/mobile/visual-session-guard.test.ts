import { expect, it, vi } from "vitest";
import type { MvpVisualSession } from "@beauty-platform/types";
import {
  activeWindow,
  canAnalyze,
  validSession,
  scheduleVisualExpiry,
} from "./visual-session-guard";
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

it("never reuses answers or recommendations after a same-attempt report change", () => {
  const prior: MvpVisualSession = {
    ...initial,
    provider: "OPENAI",
    model: "fixture",
    attempts: 1,
    status: "NEEDS_INFORMATION",
    output: {
      status: "NEEDS_INFORMATION",
      questions: ["A", "B"],
      observations: [],
      limitations: [],
      steps: [],
      searchQuery: "",
    },
  };
  expect(validSession(structuredClone(prior), "HAIR", prior, now)).toBe(true);
  for (const change of [
    { status: "FAILED" },
    { model: "other" },
    { output: { ...prior.output!, questions: ["B", "A"] } },
    { provider: null },
  ]) {
    expect(validSession({ ...prior, ...change }, "HAIR", prior, now)).toBe(
      false,
    );
  }
  const plan: MvpVisualSession = {
    ...prior,
    status: "PLAN",
    attempts: 2,
    output: {
      ...prior.output!,
      status: "PLAN",
      questions: [],
      steps: ["A"],
      searchQuery: "A",
    },
  };
  expect(validSession(plan, "HAIR", prior, now)).toBe(true);
  expect(
    validSession(
      { ...plan, output: { ...plan.output!, searchQuery: "B" } },
      "HAIR",
      plan,
      now,
    ),
  ).toBe(false);
  expect(validSession({ ...plan, attempts: 3 }, "HAIR", plan, now)).toBe(false);
});
it("expires a long consultation at its deadline and cancels timers on account changes", () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(now);
    const delay = 30 * 86400000;
    const done = vi.fn();
    const deadline = new Date(now + delay).toISOString();
    const cancel = scheduleVisualExpiry(deadline, done);
    scheduleVisualExpiry(deadline, done);
    vi.advanceTimersByTime(delay - 1);
    expect(done).not.toHaveBeenCalled();
    cancel();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});
it("does not extend access by normalizing invalid calendar days or midnight overflow", () => {
  expect(activeWindow("2026-02-29T12:00:00Z", now)).toBe(false);
  expect(activeWindow("2026-01-02T24:00:00Z", now)).toBe(false);
  expect(activeWindow("2028-02-29T00:01:00.100+03:00", now)).toBe(true);
  expect(activeWindow("2026-01-01T03:00:00+03:00", now)).toBe(false);
});
