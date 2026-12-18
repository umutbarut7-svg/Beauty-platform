import { expect, it } from "vitest";
import { DESIRED_LOOK_NOTICE } from "@beauty-platform/types";
import {
  desiredLookPolicy,
  desiredLookPreviewUri,
  readDesiredLookDraft,
} from "../desired-look-view";
import { activePhotoConsents } from "../visual-history";
const policy = {
  version: "target-v1",
  notice: DESIRED_LOOK_NOTICE,
  retentionHours: 1,
};
const accepted = {
  area: "HAIR",
  purpose: "DESIRED_LOOK",
  available: true,
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
  policy,
};
it("only admits a distinct reviewed target purpose for the selected area", () => {
  expect(desiredLookPolicy(accepted, "HAIR")).toEqual(policy);
  expect(desiredLookPolicy(accepted, "SKIN")).toBeNull();
  for (const patch of [
    { purpose: "SELF_ANALYSIS" },
    { comparisonStatus: "PLAN" },
    { available: false },
    { policy: { ...policy, notice: "Old self notice" } },
    { policy: { ...policy, retentionHours: 0 } },
  ])
    expect(desiredLookPolicy({ ...accepted, ...patch }, "HAIR")).toBeNull();
});
it("shows target grants separately and refuses unknown purposes", () => {
  const row = { id: "target", area: "HAIR", expiresAt: "2027-01-01T00:00:00Z" };
  const now = Date.parse("2026-12-18T20:00:00Z");
  expect(
    activePhotoConsents([{ ...row, purpose: "DESIRED_LOOK" }], "HAIR", now),
  ).toEqual([
    { id: "target", expiresAt: row.expiresAt, purpose: "DESIRED_LOOK" },
  ]);
  expect(
    activePhotoConsents([{ ...row, purpose: "SELF_ANALYSIS" }], "HAIR", now),
  ).toEqual([{ id: "target", expiresAt: row.expiresAt }]);
  expect(() =>
    activePhotoConsents([{ ...row, purpose: "UNKNOWN" }], "HAIR", now),
  ).toThrow();
});

it("only renders the exact current target, area, report attempt and bounded expiry", () => {
  const session = {
    id: "report",
    area: "SKIN" as const,
    status: "PLAN",
    provider: "OPENAI",
    model: "fixture",
    attempts: 1,
    expiresAt: "2027-01-01T00:00:00Z",
    output: {
      status: "PLAN" as const,
      observations: [],
      questions: [],
      steps: ["Görüş"],
      limitations: [],
      searchQuery: "bakım",
    },
  };
  const now = Date.parse("2026-12-18T20:00:00Z");
  const preview = {
    targetPhotoId: "target",
    sessionId: "report",
    area: "SKIN",
    attempts: 1,
    expiresAt: session.expiresAt,
    jpeg: "/9j/AAAA",
    comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
  };
  expect(desiredLookPreviewUri(session, "target", preview, now)).toBe(
    "data:image/jpeg;base64,/9j/AAAA",
  );
  for (const patch of [
    { targetPhotoId: "other" },
    { area: "HAIR" },
    { sessionId: "other" },
    { attempts: 2 },
    { expiresAt: "2027-01-02T00:00:00Z" },
    { jpeg: "https://example.test/photo" },
    { comparisonStatus: "PLAN" },
  ])
    expect(
      desiredLookPreviewUri(session, "target", { ...preview, ...patch }, now),
    ).toBeNull();
});

it("restores only a current linked draft and never another report or expired receipt", () => {
  const session = {
    id: "report",
    area: "NAIL" as const,
    status: "PLAN",
    attempts: 1,
    expiresAt: "2027-01-01T00:00:00Z",
    provider: "OPENAI",
    model: "fixture",
    output: null,
  };
  const now = Date.parse("2026-12-18T20:00:00Z");
  const linked = {
    sessionId: session.id,
    area: session.area,
    attempts: 1,
    comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
    draft: {
      targetPhotoId: "target",
      consentId: "grant",
      expiresAt: session.expiresAt,
    },
  };
  expect(readDesiredLookDraft(session, linked, now)).toEqual(linked);
  expect(
    readDesiredLookDraft(session, { ...linked, draft: null }, now).draft,
  ).toBeNull();
  for (const patch of [
    { sessionId: "other" },
    { area: "HAIR" },
    { attempts: 2 },
    { comparisonStatus: "PLAN" },
    { draft: { ...linked.draft, targetPhotoId: "../other" } },
    { draft: { ...linked.draft, expiresAt: "2027-02-01T00:00:00Z" } },
  ])
    expect(() =>
      readDesiredLookDraft(session, { ...linked, ...patch }, now),
    ).toThrow();
});
