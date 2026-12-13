import { describe, expect, it, vi } from "vitest";
import { readAICostTotals } from "./ai-cost-totals.js";

const start = new Date("2026-12-01T00:00:00Z");
const end = new Date("2026-12-02T00:00:00Z");

describe("AI cost totals", () => {
  it("preserves exact totals and separate currencies", async () => {
    const rows = [
      {
        currency: "TRY",
        costMicroMinor: "9223372036854775808",
        receiptCount: "2",
      },
      { currency: "USD", costMicroMinor: "1", receiptCount: "1" },
    ];
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue(rows) };
    expect(await readAICostTotals(db, "a", start, end)).toEqual(rows);
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('WHERE "businessId" = $1'),
      "a",
      start,
      end,
    );
  });

  it("returns no rows rather than inventing observed cost", async () => {
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    expect(await readAICostTotals(db, "a", start, end)).toEqual([]);
  });

  it("rejects invalid or unbounded periods before database access", async () => {
    const db = { $queryRawUnsafe: vi.fn() };
    for (const until of [start, new Date(NaN), new Date("2028-01-01")]) {
      await expect(readAICostTotals(db, "a", start, until)).rejects.toThrow(
        RangeError,
      );
    }
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });
});
