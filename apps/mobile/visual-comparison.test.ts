import { expect, it } from "vitest";
import type {
  MvpVisualSession,
  VisualComparison,
} from "@beauty-platform/types";
import { comparisonPair, comparisonFrames } from "./visual-comparison";
const now = Date.parse("2026-12-17T12:00:00Z");
const expiresAt = "2026-12-17T13:00:00Z";
const raw: VisualComparison = {
  area: "SKIN",
  items: [
    { sessionId: "a", attempts: 1, storedAt: "2026-12-17T10:00:00Z" },
    { sessionId: "b", attempts: 2, storedAt: "2026-12-17T11:00:00Z" },
  ],
};
it("requires two distinct, chronological, same-area records; no guessing", () => {
  expect(comparisonPair(raw, "SKIN", now)).toEqual(raw.items);
  expect(comparisonPair(raw, "HAIR", now)).toBeNull();
  expect(
    comparisonPair({ ...raw, items: raw.items.slice(0, 1) }, "SKIN", now),
  ).toBeNull();
  expect(
    comparisonPair(
      { ...raw, items: [raw.items[0], raw.items[0]] },
      "SKIN",
      now,
    ),
  ).toBeNull();
  expect(
    comparisonPair({ ...raw, items: [...raw.items].reverse() }, "SKIN", now),
  ).toBeNull();
});
it("shows both current verified private photos or neither", () => {
  const pair = comparisonPair(raw, "SKIN", now)!;
  const sessions: MvpVisualSession[] = pair.map((row) => ({
    area: "SKIN",
    id: row.sessionId,
    attempts: row.attempts,
    status: "PLAN",
    provider: "OPENAI",
    model: "fixture",
    expiresAt,
    output: {
      status: "PLAN",
      observations: [],
      questions: [],
      steps: ["fixture"],
      searchQuery: "fixture",
      limitations: [],
    },
  }));
  const previews = pair.map((row) => ({
    area: "SKIN" as const,
    sessionId: row.sessionId,
    attempts: row.attempts,
    expiresAt,
    jpeg: "/9j/AAAA",
  }));
  expect(comparisonFrames(pair, sessions, previews, "SKIN", now)).toHaveLength(
    2,
  );
  expect(
    comparisonFrames(pair, sessions, [previews[0]!], "SKIN", now),
  ).toBeNull();
  expect(
    comparisonFrames(
      pair,
      sessions,
      [previews[0]!, { ...previews[1]!, area: "HAIR" }],
      "SKIN",
      now,
    ),
  ).toBeNull();
  expect(
    comparisonFrames(
      pair,
      sessions,
      [previews[0]!, { ...previews[1]!, attempts: 3 }],
      "SKIN",
      now,
    ),
  ).toBeNull();
  expect(
    comparisonFrames(
      pair,
      [sessions[0]!, { ...sessions[1]!, provider: null }],
      previews,
      "SKIN",
      now,
    ),
  ).toBeNull();
  expect(
    comparisonFrames(pair, sessions, previews, "SKIN", Date.parse(expiresAt)),
  ).toBeNull();
});
