import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canonicalTenderEvidence,
  signedTenderConfigured,
  verifyTenderEvidence,
  type SignedTenderEvidence,
} from "./signed-tender-evidence.js";
const scope = {
  businessId: "tenant",
  method: "POS" as const,
  start: new Date("2026-12-01T00:00:00.000Z"),
  end: new Date("2026-12-02T00:00:00.000Z"),
};
const now = new Date("2026-12-03T00:00:00.000Z");
function fixture() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  vi.stubEnv("ORZELL_SIGNED_TENDER_ENABLED", "true");
  vi.stubEnv("ORZELL_SIGNED_TENDER_BUSINESS_ID", "tenant");
  vi.stubEnv("ORZELL_SIGNED_TENDER_SIGNER_ID", "test-signer");
  vi.stubEnv(
    "ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64",
    publicKey.export({ format: "der", type: "spki" }).toString("base64"),
  );
  const e: SignedTenderEvidence = {
    version: "ORZELL_TENDER_TOTALS_V1",
    evidenceId: "statement",
    signerId: "test-signer",
    businessId: "tenant",
    method: "POS",
    currency: "TRY",
    start: scope.start.toISOString(),
    end: scope.end.toISOString(),
    issuedAt: scope.end.toISOString(),
    coverage: "COMPLETE",
    basis: "GROSS_TRANSACTIONS",
    collectedMinor: "1234",
    refundedMinor: "0",
    signature: "",
  };
  e.signature = sign(null, canonicalTenderEvidence(e), privateKey).toString(
    "base64url",
  );
  return e;
}
afterEach(() => vi.unstubAllEnvs());
describe("signed tender proof", () => {
  it("only advertises availability with a valid tenant-bound signer", () => {
    fixture();
    expect(signedTenderConfigured("tenant")).toBe(true);
    expect(signedTenderConfigured("other")).toBe(false);
    vi.stubEnv("ORZELL_SIGNED_TENDER_SIGNER_ID", "");
    expect(signedTenderConfigured("tenant")).toBe(false);
    vi.stubEnv("ORZELL_SIGNED_TENDER_SIGNER_ID", "test-signer");
    vi.stubEnv("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64", "invalid");
    expect(signedTenderConfigured("tenant")).toBe(false);
    const { publicKey } = generateKeyPairSync("x25519");
    vi.stubEnv(
      "ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64",
      publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    );
    expect(signedTenderConfigured("tenant")).toBe(false);
  });
  it("verifies an exact tenant-bound canonical signature", () => {
    const e = fixture();
    expect(verifyTenderEvidence(e, scope, now)).toEqual(e);
  });
  it("rejects altered totals, unknown fields and wrong scope", () => {
    const e = fixture();
    expect(() =>
      verifyTenderEvidence({ ...e, collectedMinor: "1235" }, scope, now),
    ).toThrow();
    expect(() =>
      verifyTenderEvidence({ ...e, bankAccount: "secret" }, scope, now),
    ).toThrow();
    expect(() =>
      verifyTenderEvidence(e, { ...scope, method: "BANK_TRANSFER" }, now),
    ).toThrow();
  });
  it("fails closed when gate, pinned key or issuance time is invalid", () => {
    const e = fixture();
    expect(() =>
      verifyTenderEvidence(e, scope, new Date("2026-12-01")),
    ).toThrow();
    vi.stubEnv("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64", "invalid");
    expect(() => verifyTenderEvidence(e, scope, now)).toThrow("NOT_CONFIGURED");
    vi.stubEnv("ORZELL_SIGNED_TENDER_ENABLED", "false");
    expect(() => verifyTenderEvidence(e, scope, now)).toThrow("NOT_CONFIGURED");
  });
});
