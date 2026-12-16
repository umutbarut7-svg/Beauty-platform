import { it, expect } from "vitest";
import {
  reportPreviewUri,
  visibleVisualReport,
  areaCapability,
} from "./visual-report-view";
const expiresAt = new Date(60000).toISOString();
const output = {
  status: "PLAN" as const,
  observations: [],
  questions: [],
  steps: ["fixture"],
  limitations: [],
  searchQuery: "fixture",
};
const session = {
  area: "HAIR" as const,
  id: "test",
  status: "PLAN",
  attempts: 1,
  provider: "OPENAI",
  model: "fixture",
  expiresAt,
  output,
};
it("requires attribution, a current plan and valid display fields", () => {
  expect(visibleVisualReport(session, 1)).toBe(output);
  for (const change of [
    { area: "SKIN" },
    { area: undefined },
    { provider: null },
    { model: null },
    { attempts: 0 },
    { status: "REVOKED" },
    { status: "RUNNING" },
    { expiresAt: "invalid" },
    { output: { ...output, steps: [] } },
    { output: { ...output, observations: [{}] } },
  ]) {
    expect(
      visibleVisualReport({ ...session, ...change } as typeof session, 1),
    ).toBeNull();
  }
  expect(visibleVisualReport(session, 60000)).toBeNull();
});
it("only displays clarifying questions during a matching follow-up", () => {
  const questions = {
    ...output,
    status: "NEEDS_INFORMATION" as const,
    questions: ["fixture"],
    steps: [],
    searchQuery: "",
  };
  expect(visibleVisualReport({ ...session, output: questions }, 1)).toBeNull();
  expect(
    visibleVisualReport(
      { ...session, status: questions.status, output: questions },
      1,
    ),
  ).toBe(questions);
});
it("binds a private preview to the requested session, attempt and lifetime", () => {
  const preview = {
    area: "HAIR" as const,
    sessionId: "test",
    expiresAt,
    attempts: 1,
    jpeg: "/9j/AAAA",
  };
  expect(reportPreviewUri(session, preview, 1)).toBe(
    "data:image/jpeg;base64,/9j/AAAA",
  );
  for (const change of [
    { area: "SKIN" as const },
    { sessionId: "foreign" },
    { attempts: 2 },
    { jpeg: "https://example.org" },
    { expiresAt: new Date(61000).toISOString() },
    { expiresAt: new Date(0).toISOString() },
  ]) {
    expect(reportPreviewUri(session, { ...preview, ...change }, 1)).toBeNull();
  }
});

it("only accepts complete, independently scoped readiness and verified reports", () => {
  const ready = {
    area: "SKIN",
    available: true,
    reason: "READY",
    policy: { version: "skin-v1", notice: "Skin notice", retentionHours: 1 },
  };
  expect(areaCapability(ready, "SKIN").available).toBe(true);
  for (const value of [
    { ...ready, area: "HAIR" },
    { ...ready, available: false },
    { ...ready, policy: null },
    { ...ready, policy: { ...ready.policy, retentionHours: 0 } },
    null,
  ]) {
    expect(areaCapability(value, "SKIN")).toMatchObject({
      available: false,
      policy: null,
    });
  }
  for (const area of ["SKIN", "NAIL"] as const) {
    const scoped = { ...session, area };
    expect(visibleVisualReport(scoped, 1, area)).toBe(output);
    expect(visibleVisualReport(scoped, 1, "HAIR")).toBeNull();
    const preview = {
      area,
      sessionId: "test",
      expiresAt,
      attempts: 1,
      jpeg: "/9j/AAAA",
    };
    expect(reportPreviewUri(scoped, preview, 1)).toBe(
      "data:image/jpeg;base64,/9j/AAAA",
    );
    expect(
      reportPreviewUri(scoped, { ...preview, area: "HAIR" }, 1),
    ).toBeNull();
  }
});
it("never shows a plan or search query while clarification is required", () => {
  const out = {
    ...output,
    status: "NEEDS_INFORMATION" as const,
    questions: ["fixture"],
  };
  expect(
    visibleVisualReport({ ...session, status: out.status, output: out }, 1),
  ).toBeNull();
});
