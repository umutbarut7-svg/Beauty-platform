import { describe, expect, it, vi } from "vitest";
import { staffPaymentIntegrity } from "./staff-payment-integrity.js";

const from = new Date("2026-12-01T00:00:00Z");
const until = new Date("2027-01-01T00:00:00Z");

describe("staff payment integrity", () => {
  it("returns separate currency evidence counts without numeric coercion", async () => {
    const rows = [
      {
        currency: "TRY",
        earningCount: "10",
        commissionMismatchCount: "2",
        paymentMismatchCount: "1",
        unlinkedDrawerCount: "1",
      },
      {
        currency: "USD",
        earningCount: "3",
        commissionMismatchCount: "0",
        paymentMismatchCount: "0",
        unlinkedDrawerCount: "0",
      },
    ];
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue(rows) };
    expect(await staffPaymentIntegrity(db, "a", from, until)).toEqual(rows);
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('e."businessId" = $1'),
      "a",
      from,
      until,
    );
  });

  it("does not treat an empty evidence set as a successful reconciliation", async () => {
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    expect(await staffPaymentIntegrity(db, "a", from, until)).toEqual([]);
  });

  it("rejects empty tenant scope and invalid or unbounded periods", async () => {
    const db = { $queryRawUnsafe: vi.fn() };
    await expect(staffPaymentIntegrity(db, "", from, until)).rejects.toThrow(
      RangeError,
    );
    for (const end of [from, new Date(NaN), new Date("2028-01-01")]) {
      await expect(staffPaymentIntegrity(db, "a", from, end)).rejects.toThrow(
        RangeError,
      );
    }
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("propagates database failures instead of reporting clean evidence", async () => {
    const db = {
      $queryRawUnsafe: vi.fn().mockRejectedValue(new Error("Unavailable")),
    };
    await expect(staffPaymentIntegrity(db, "a", from, until)).rejects.toThrow(
      "Unavailable",
    );
  });
});
