import { expect, it } from "vitest";
import {
  readVisualMatches,
  readVisualMatchingStatus,
} from "../visual-matching-view";

const match = {
  businessId: "business-1",
  serviceId: "service-1",
  businessName: "Örnek Salon",
  serviceName: "Saç bakımı",
  similarity: 0.86,
};
const result = {
  provider: "OPENAI_PGVECTOR",
  status: "MATCHED",
  items: [match],
};
const empty = { provider: "OPENAI_PGVECTOR", status: "NO_MATCH", items: [] };

it("accepts actual matching results and does not preserve untrusted score or booking metadata", () => {
  expect(
    readVisualMatches({
      ...result,
      items: [{ ...match, beautyScore: 95, isVerified: true }],
    }),
  ).toEqual(result);
  expect(readVisualMatches(empty)).toEqual(empty);
  expect(
    readVisualMatches({ ...empty, reason: "CONSULTATION_UNCLEAR" }),
  ).toMatchObject({ reason: "CONSULTATION_UNCLEAR" });
});
it("rejects unverified provider, status, duplicate references, invalid ids, missing text and nonfinite similarity", () => {
  for (const raw of [
    null,
    { ...result, provider: "UNKNOWN" },
    { ...result, items: [] },
    { ...empty, items: [match] },
    { ...result, reason: "CONSULTATION_UNCLEAR" },
    { ...result, items: [match, match] },
    { ...result, items: [{ ...match, serviceId: "../wrong" }] },
    { ...result, items: [{ ...match, businessName: "" }] },
    { ...result, items: [{ ...match, serviceName: "Saç\nBakımı" }] },
    { ...result, items: [{ ...match, similarity: Infinity }] },
    { ...result, items: [{ ...match, similarity: 40 }] },
  ]) {
    expect(() => readVisualMatches(raw)).toThrow();
  }
});
it("allows only authoritative states and revisions linked to refreshable prior no-match results", () => {
  const revision = "a".repeat(64);
  expect(readVisualMatchingStatus({ status: "RUNNING", result: null })).toEqual(
    { status: "RUNNING", result: null },
  );
  expect(
    readVisualMatchingStatus({
      status: "FAILED",
      result: empty,
      refreshRevision: revision,
    }),
  ).toEqual({ status: "FAILED", result: empty, refreshRevision: revision });
  expect(readVisualMatchingStatus({ status: "READY", result })).toEqual({
    status: "READY",
    result,
  });
  for (const raw of [
    { status: "READY", result: null },
    { status: "RUNNING", result },
    { status: "NOT_REQUESTED", result },
    { status: "FAILED", result: empty, refreshRevision: "bad" },
    { status: "READY", result, refreshRevision: revision },
    {
      status: "READY",
      result: { ...empty, reason: "CONSULTATION_UNCLEAR" },
      refreshRevision: revision,
    },
  ])
    expect(() => readVisualMatchingStatus(raw)).toThrow();
});
