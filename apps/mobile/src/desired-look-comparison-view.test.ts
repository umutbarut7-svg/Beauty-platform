import { expect, it } from "vitest";
import {
  DESIRED_LOOK_COMPARISON_NOTICE,
  deriveDesiredLookComparison,
  visualFindingFields,
  type MvpVisualSession,
} from "@beauty-platform/types";
import {
  comparisonPolicy,
  comparisonReceipt,
} from "../desired-look-comparison-view";

const now = Date.parse("2026-12-18T20:00:00Z");
const session: MvpVisualSession = {
  id: "report",
  area: "HAIR",
  status: "PLAN",
  attempts: 1,
  expiresAt: "2027-01-01T00:00:00Z",
  provider: "OPENAI",
  model: "fixture",
  output: {
    status: "PLAN",
    observations: [],
    questions: [],
    steps: ["Danış"],
    searchQuery: "saç bakımı",
    limitations: [],
  },
};
const policy = {
  version: "reviewed-v1",
  notice: DESIRED_LOOK_COMPARISON_NOTICE,
  retentionHours: 1,
};
it("requires a distinct two-photo reviewed policy and never upgrades ordinary target consent", () => {
  const ready = {
    area: "HAIR",
    available: true,
    reason: "COMPARISON_READY_FOR_AUTHORIZATION",
    policy,
  };
  expect(comparisonPolicy(ready, "HAIR")).toEqual(policy);
  expect(comparisonPolicy(ready, "NAIL")).toBeNull();
  expect(comparisonPolicy({ ...ready, available: false }, "HAIR")).toBeNull();
  expect(
    comparisonPolicy(
      { ...ready, policy: { ...policy, notice: "Only target upload consent" } },
      "HAIR",
    ),
  ).toBeNull();
});
it("only presents a bound, complete qualitative comparison and rejects tampered or expired receipts", () => {
  const fields = visualFindingFields("HAIR");
  const values = Object.fromEntries(
    Object.entries(fields).map(([key, field]) => [
      key,
      Object.keys(field.values)[0],
    ]),
  );
  const comparison = deriveDesiredLookComparison("HAIR", {
    area: "HAIR",
    current: values,
    target: values,
  })!;
  const receipt = {
    area: "HAIR",
    sessionId: "report",
    targetPhotoId: "target",
    attempts: 1,
    status: "READY",
    expiresAt: session.expiresAt,
    comparison,
  };
  expect(comparisonReceipt(session, "target", receipt, now).comparison).toEqual(
    comparison,
  );
  for (const patch of [
    { area: "SKIN" },
    { targetPhotoId: "other" },
    { sessionId: "other" },
    { attempts: 2 },
    { status: "RUNNING" },
    { expiresAt: "2027-02-01T00:00:00Z" },
    { comparison: { ...comparison, similarity: 90 } },
    {
      comparison: {
        ...comparison,
        items: comparison.items.map((x) => ({
          ...x,
          difference: "DIFFERENT_VISIBLE_CATEGORY",
        })),
      },
    },
  ])
    expect(() =>
      comparisonReceipt(session, "target", { ...receipt, ...patch }, now),
    ).toThrow();
  expect(
    comparisonReceipt(
      session,
      "target",
      { ...receipt, status: "FAILED", comparison: null },
      now,
    ).comparison,
  ).toBeNull();
});
