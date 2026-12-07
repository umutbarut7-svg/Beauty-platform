import { describe, expect, it } from "vitest";
import { matchesQuoteReplay, quoteMutationFingerprint } from "./quote-replay-guard.js";
import type { QuoteMutation } from "./quote-replay-guard.js";

const input: QuoteMutation = {
  businessId: "supplier", quoteId: "quote", actorId: "actor",
  action: "QUOTE", expectedRevision: 0, unitPrice: "12.50",
  currency: "TRY", note: "offer",
};

describe("quote mutation replay", () => {
  const fingerprint = quoteMutationFingerprint(input);
  it("accepts exact retry", () => {
    expect(matchesQuoteReplay(fingerprint, input)).toBe(true);
  });
  it.each(["businessId", "quoteId", "actorId", "currency", "note"] as const)(
    "rejects changed %s", (field) => {
      expect(matchesQuoteReplay(fingerprint, { ...input, [field]: field === "currency" ? "USD" : "other" })).toBe(false);
    },
  );
  it("rejects changed revision", () => {
    expect(matchesQuoteReplay(fingerprint, { ...input, expectedRevision: 1 })).toBe(false);
  });
  it.each(["0", "-1", "1.001", "1e3"])("rejects invalid price %s", (unitPrice) => {
    expect(() => quoteMutationFingerprint({ ...input, unitPrice })).toThrow();
  });
  it("rejects price on decline", () => {
    expect(() => quoteMutationFingerprint({ ...input, action: "DECLINE" })).toThrow();
  });
});
