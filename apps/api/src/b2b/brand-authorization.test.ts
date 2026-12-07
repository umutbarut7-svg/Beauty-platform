import { describe, expect, it } from "vitest";
import { hasVerifiedBrandAuthorization } from "./brand-authorization.js";
import type { BrandAuthorization, BrandScope } from "./brand-authorization.js";

const scope: BrandScope = {
  brandId: "brand",
  supplierBusinessId: "supplier",
  marketId: "TR",
  categoryId: "hair",
};
const evidence: BrandAuthorization = {
  ...scope,
  status: "VERIFIED",
  validFrom: new Date("2026-01-01T00:00:00Z"),
  validUntil: new Date("2027-01-01T00:00:00Z"),
  revokedAt: null,
};
const now = new Date("2026-12-07T00:00:00Z");

describe("brand authorization", () => {
  it("accepts verified scoped evidence", () => {
    expect(hasVerifiedBrandAuthorization(evidence, scope, now)).toBe(true);
  });
  it.each(["brandId", "supplierBusinessId", "marketId", "categoryId"] as const)(
    "rejects mismatched %s", (field) => {
      expect(hasVerifiedBrandAuthorization(evidence, { ...scope, [field]: "other" }, now)).toBe(false);
    },
  );
  it.each(["DECLARED", "REVOKED"] as const)("rejects %s", (status) => {
    expect(hasVerifiedBrandAuthorization({ ...evidence, status }, scope, now)).toBe(false);
  });
  it("rejects revoked evidence", () => {
    expect(hasVerifiedBrandAuthorization({ ...evidence, revokedAt: now }, scope, now)).toBe(false);
  });
  it("rejects expired evidence at boundary", () => {
    expect(hasVerifiedBrandAuthorization(evidence, scope, evidence.validUntil)).toBe(false);
  });
  it("rejects invalid time", () => {
    expect(hasVerifiedBrandAuthorization(evidence, scope, new Date(NaN))).toBe(false);
  });
  it("rejects future evidence", () => {
    expect(hasVerifiedBrandAuthorization(evidence, scope, new Date(0))).toBe(false);
  });
});
