import { describe, expect, it, vi } from "vitest";
import {
  parseDailyClose,
  readDailyClose,
  validDay,
  dailyTenderBreakdown,
} from "./daily-close";
const tender = (method: string | null, collectedMinor = "0") => ({
  method,
  collectedMinor,
  refundedMinor: "0",
});
const total = {
  currency: "TRY",
  collectedMinor: "9007199254740993",
  refundedMinor: "0",
  commissionMinor: "1",
  platformFeeMinor: "0",
  discountMinor: "0",
  netMinor: "9007199254740992",
  tenders: [
    tender("CASH", "9007199254740993"),
    tender("POS"),
    tender("BANK_TRANSFER"),
    tender(null),
  ],
  staff: [
    {
      actorId: null,
      name: null,
      ticketCount: 0,
      collectedMinor: "9007199254740993",
      refundedMinor: "0",
      cashInMinor: "0",
      cashOutMinor: "0",
    },
  ],
  personnel: null,
};
const base = {
  businessId: "a",
  day: "2026-12-09",
  timezone: "Europe/Istanbul",
  totals: [total],
  shifts: [],
};
describe("daily closing report", () => {
  it("accepts server business-day cutoff for today's and older reports without the device clock", () => {
    expect(
      parseDailyClose({ ...base, completedThrough: "2026-12-08" }, "a")
        .completedThrough,
    ).toBe("2026-12-08");
    expect(
      parseDailyClose({ ...base, completedThrough: "2026-12-10" }, "a")
        .completedThrough,
    ).toBe("2026-12-10");
    expect(parseDailyClose(base, "a").completedThrough).toBeUndefined();
    expect(() =>
      parseDailyClose({ ...base, completedThrough: "2026-12-07" }, "a"),
    ).toThrow();
    expect(() =>
      parseDailyClose({ ...base, completedThrough: "2026-02-30" }, "a"),
    ).toThrow();
  });
  it("preserves large exact amounts and unknown payment classifications", () => {
    expect(parseDailyClose(base, "a").totals[0]?.netMinor).toBe(
      "9007199254740992",
    );
    expect(parseDailyClose(base, "a").totals[0]?.tenders[3]?.method).toBeNull();
  });
  it("orders tender cards, retains zero known methods and shows unclassified amounts without rounding", () => {
    const [parsed] = parseDailyClose(base, "a").totals;
    expect(
      dailyTenderBreakdown({
        ...parsed!,
        tenders: [...parsed!.tenders].reverse(),
      }).map((x) => x.method),
    ).toEqual(["CASH", "POS", "BANK_TRANSFER"]);
    const [unknown] = parseDailyClose(
      {
        ...base,
        totals: [
          {
            ...total,
            tenders: [
              tender(null, total.collectedMinor),
              tender("POS"),
              tender("BANK_TRANSFER"),
              tender("CASH"),
            ],
          },
        ],
      },
      "a",
    ).totals;
    expect(dailyTenderBreakdown(unknown!).at(-1)).toMatchObject({
      method: null,
      collectedMinor: "9007199254740993",
    });
  });
  it("keeps signed operating expense adjustments separate from ledger net", () => {
    expect(
      parseDailyClose(base, "a").totals[0]?.operatingExpenseMinor,
    ).toBeNull();
    expect(
      parseDailyClose(
        { ...base, totals: [{ ...total, operatingExpenseMinor: "-540" }] },
        "a",
      ).totals[0],
    ).toMatchObject({
      operatingExpenseMinor: "-540",
      netMinor: total.netMinor,
    });
  });
  it("rejects mismatched scopes, duplicate currencies, false net and inconsistent tender sums", () => {
    expect(() => parseDailyClose(base, "b")).toThrow();
    expect(() => parseDailyClose(base, "a", "2026-12-08")).toThrow();
    expect(() =>
      parseDailyClose({ ...base, totals: [total, total] }, "a"),
    ).toThrow();
    expect(() =>
      parseDailyClose({ ...base, totals: [{ ...total, netMinor: "0" }] }, "a"),
    ).toThrow();
    expect(() =>
      parseDailyClose(
        {
          ...base,
          totals: [
            {
              ...total,
              tenders: [
                tender("CASH"),
                tender("POS"),
                tender("BANK_TRANSFER"),
                tender(null),
              ],
            },
          ],
        },
        "a",
      ),
    ).toThrow();
  });
  it("does not fabricate a closing count for an open shift", () => {
    const shift = {
      id: "shift",
      businessId: "a",
      currency: "TRY",
      openingMinor: "10",
      openedAt: "2026-12-09T10:00:00Z",
      closedAt: null,
      expectedClosingMinor: null,
      countedClosingMinor: null,
      closingVarianceMinor: null,
      openedByName: null,
      closedByName: null,
    };
    expect(
      parseDailyClose({ ...base, shifts: [shift] }, "a").shifts[0],
    ).toMatchObject({ closed: false, closingVarianceMinor: null });
  });
  it("uses business-local current day by default and validates explicit dates", async () => {
    const request = vi.fn().mockResolvedValue(base);
    await readDailyClose({ request }, "a");
    await readDailyClose({ request }, "a", "2026-12-09");
    expect(validDay("2026-02-30")).toBe(false);
    await expect(
      readDailyClose({ request }, "a", "2026-02-30"),
    ).rejects.toThrow();
    expect(request.mock.calls).toEqual([
      ["/businesses/a/financial/daily-close"],
      ["/businesses/a/financial/daily-close?day=2026-12-09"],
    ]);
  });
});
