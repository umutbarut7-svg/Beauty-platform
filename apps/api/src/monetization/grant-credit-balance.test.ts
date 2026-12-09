import { describe, expect, it } from "vitest";
import {
  calculateGrantCreditBalance,
  describeCreditGrant,
} from "./grant-credit-balance.js";

const createdAt = new Date("2026-11-01T00:00:00Z");
const expiresAt = new Date("2026-12-01T00:00:00Z");
const asOf = new Date("2026-12-08T00:00:00Z");
const consumed = {
  id: "c",
  grantId: "expired",
  amountMinor: 80n,
  createdAt,
};
const expired = {
  id: "expired",
  currency: "TRY",
  amountMinor: 100n,
  createdAt,
  expiresAt,
  consumptions: [consumed],
};
const active = {
  ...expired,
  id: "active",
  expiresAt: null,
  consumptions: [],
};

describe("grant-linked credit balance", () => {
  it("does not charge expired consumption against an active grant", () => {
    expect(
      calculateGrantCreditBalance([expired, active], "TRY", asOf),
    ).toMatchObject({
      unexpiredUnconsumedMinor: 100n,
      expiredUnconsumedMinor: 20n,
      consumedMinor: 80n,
    });
  });

  it("reports overconsumption even if another grant has credit", () => {
    const overdrawn = {
      ...expired,
      consumptions: [{ ...consumed, amountMinor: 110n }],
    };
    expect(
      calculateGrantCreditBalance([overdrawn, active], "TRY", asOf),
    ).toMatchObject({
      status: "REVIEW_REQUIRED",
      overConsumedMinor: 10n,
      unexpiredUnconsumedMinor: 100n,
    });
  });

  it("excludes expired remainder at the exact expiry boundary", () => {
    expect(
      calculateGrantCreditBalance([expired], "TRY", expiresAt),
    ).toMatchObject({
      unexpiredUnconsumedMinor: 0n,
      expiredUnconsumedMinor: 20n,
    });
  });

  it("does not include future grants in a historical balance", () => {
    const future = {
      ...active,
      createdAt: new Date("2026-12-09T00:00:00Z"),
    };
    expect(calculateGrantCreditBalance([future], "TRY", asOf)).toMatchObject({
      unexpiredUnconsumedMinor: 0n,
    });
  });

  it("rejects mixed currencies and duplicated grants", () => {
    expect(() =>
      calculateGrantCreditBalance(
        [expired, { ...active, currency: "USD" }],
        "TRY",
        asOf,
      ),
    ).toThrow(RangeError);
    expect(() =>
      calculateGrantCreditBalance([active, active], "TRY", asOf),
    ).toThrow(RangeError);
  });

  it("rejects cross-grant, duplicate and post-expiry consumption", () => {
    const invalid = [
      [{ ...consumed, grantId: "other" }],
      [consumed, consumed],
      [{ ...consumed, createdAt: expiresAt }],
    ];
    for (const consumptions of invalid) {
      expect(() =>
        calculateGrantCreditBalance(
          [{ ...expired, consumptions }],
          "TRY",
          asOf,
        ),
      ).toThrow(RangeError);
    }
  });
});

describe("referral credit reporting eligibility", () => {
  const grant = {
    ...active,
    businessId: "business",
    userId: "customer",
    sourceType: "GROWTH_REFERRAL",
    sourceId: "referral",
  };
  const reward = {
    businessId: grant.businessId,
    creditGrantId: grant.id,
    referralId: grant.sourceId,
    beneficiaryType: "USER",
    beneficiaryId: grant.userId,
    type: "CREDIT",
    status: "GRANTED",
    amountMinor: grant.amountMinor,
    currency: grant.currency,
    expiresAt: null,
    reversedAt: null,
  };
  it("reports exact remainder without enabling spending", () => {
    expect(describeCreditGrant(grant, [reward], asOf)).toEqual({
      creditStatus: "RECORDED",
      eligibleRemainderMinor: "100",
      spendingEnabled: false,
    });
  });
  it("excludes revoked rewards even with an unexpired grant", () => {
    expect(
      describeCreditGrant(grant, [{ ...reward, status: "REVERSED" }], asOf),
    ).toMatchObject({
      creditStatus: "REVOKED",
      eligibleRemainderMinor: "0",
      spendingEnabled: false,
    });
  });
  it("fails closed for missing, duplicate and mismatched reward evidence", () => {
    for (const evidence of [
      [],
      [reward, reward],
      [{ ...reward, businessId: "other" }],
      [{ ...reward, beneficiaryId: "other" }],
      [{ ...reward, amountMinor: 101n }],
      [{ ...reward, currency: "USD" }],
    ]) {
      expect(describeCreditGrant(grant, evidence, asOf)).toMatchObject({
        creditStatus: "REVIEW_REQUIRED",
        eligibleRemainderMinor: "0",
        spendingEnabled: false,
      });
    }
  });
  it("reports expired and exhausted grants without eligible remainder", () => {
    expect(
      describeCreditGrant(
        { ...grant, expiresAt },
        [{ ...reward, expiresAt }],
        asOf,
      ),
    ).toMatchObject({ creditStatus: "EXPIRED", eligibleRemainderMinor: "0" });
    expect(
      describeCreditGrant(
        {
          ...grant,
          consumptions: [{ ...consumed, grantId: grant.id, amountMinor: 100n }],
        },
        [reward],
        asOf,
      ),
    ).toMatchObject({ creditStatus: "EXHAUSTED", eligibleRemainderMinor: "0" });
  });
});
