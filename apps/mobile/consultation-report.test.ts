import { it, expect } from "vitest";
import { reportPreviewUri, visibleVisualReport } from "./visual-report-view";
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
    sessionId: "test",
    expiresAt,
    attempts: 1,
    jpeg: "/9j/AAAA",
  };
  expect(reportPreviewUri(session, preview, 1)).toBe(
    "data:image/jpeg;base64,/9j/AAAA",
  );
  for (const change of [
    { sessionId: "foreign" },
    { attempts: 2 },
    { jpeg: "https://example.org" },
    { expiresAt: new Date(61000).toISOString() },
    { expiresAt: new Date(0).toISOString() },
  ]) {
    expect(reportPreviewUri(session, { ...preview, ...change }, 1)).toBeNull();
  }
});
