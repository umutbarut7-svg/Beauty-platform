import { describe, expect, it } from "vitest";
import { calculateGrantCreditBalance } from "./grant-credit-balance.js";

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
    expect(
      calculateGrantCreditBalance([future], "TRY", asOf),
    ).toMatchObject({ unexpiredUnconsumedMinor: 0n });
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
