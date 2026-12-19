import "reflect-metadata";
import { validateSync } from "class-validator";
import { expect, it } from "vitest";
import { EXPERT_REVIEW_POLICY_VERSION } from "@beauty-platform/types";
import {
  AppendExpertReviewDto,
  ShareExpertReviewDto,
} from "./visual-expert-review.dto.js";

it("requires the exact purpose/version, recipient and report fingerprint", () => {
  const base = {
    analysisId: "report",
    area: "HAIR",
    expectedRecipientId: "a".repeat(64),
    sourceFingerprint: "b".repeat(64),
    requestId: "key",
    accepted: true,
    policyVersion: EXPERT_REVIEW_POLICY_VERSION,
  };
  const validate = (values: object) =>
    validateSync(Object.assign(new ShareExpertReviewDto(), values));
  expect(validate(base)).toEqual([]);
  for (const change of [
    { accepted: false },
    { accepted: "true" },
    { policyVersion: "obsolete" },
    { expectedRecipientId: "someone" },
    { sourceFingerprint: "missing" },
    { area: "OTHER" },
  ])
    expect(validate({ ...base, ...change })).not.toEqual([]);
});

it("requires a professional-authored note and a cosmetic review action", () => {
  const validate = (values: object) =>
    validateSync(Object.assign(new AppendExpertReviewDto(), values));
  expect(
    validate({
      kind: "APPROVED",
      note: "Synthetic cosmetic note",
      requestId: "key",
    }),
  ).toEqual([]);
  for (const change of [
    { kind: "MEDICAL_APPROVAL", note: "note", requestId: "key" },
    { kind: "APPROVED", note: "", requestId: "key" },
    { kind: "CORRECTION", note: "a".repeat(1001), requestId: "key" },
  ])
    expect(validate(change)).not.toEqual([]);
});
