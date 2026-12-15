import { expect, it } from "vitest";
import {
  contributionTotals,
  readServiceContribution,
  moreServiceContribution,
} from "./business-inventory.js";
import {
  appendExpenses,
  netExpenses,
  type Page,
} from "./finance/operating-expenses.js";
import type { MvpApiClient } from "./mvp-client.js";
const until = "2026-12-15T00:00:00.000Z";
const row = (id: number, currency = "TRY") => ({
  serviceId: "s" + String(id).padStart(3, "0"),
  serviceName: "Test",
  currency,
  minorUnit: 2,
  completed: "1",
  missingCollection: "0",
  missingMaterials: "0",
  missingCommission: "0",
  collectedMinor: "10000",
  refundedMinor: "500",
  materialMinor: "300",
  commissionMinor: "2000",
  contributionMinor: "7200",
});
const first = {
  businessId: "a",
  since: "2026-11-15T00:00:00.000Z",
  until,
  items: Array.from({ length: 100 }, (_, i) => row(i)),
  hasMore: true,
  nextCursor: ["a", Date.parse(until), "s099", "TRY"].join("."),
};
const api = (data: unknown): Pick<MvpApiClient, "request"> => ({
  request: async <T>() => data as T,
});
it("continues on a second currency at a service boundary without losing prior results", async () => {
  const page = await readServiceContribution(api(first), "a");
  const next = {
    ...first,
    items: [row(99, "USD"), row(100)],
    hasMore: false,
    nextCursor: null,
  };
  const result = await moreServiceContribution(api(next), "a", page);
  expect(result.items).toHaveLength(102);
  expect(result.nextCursor).toBeNull();
  expect(page.items).toHaveLength(100);
  await expect(moreServiceContribution(api(next), "b", page)).rejects.toThrow();
  await expect(
    moreServiceContribution(api({ ...next, items: [row(99)] }), "a", page),
  ).rejects.toThrow();
  await expect(
    moreServiceContribution(
      api({
        ...next,
        since: "2026-11-16T00:00:00.000Z",
        until: "2026-12-16T00:00:00.000Z",
      }),
      "a",
      page,
    ),
  ).rejects.toThrow();
  await expect(
    readServiceContribution(api({ ...first, nextCursor: "wrong" }), "a"),
  ).rejects.toThrow();
});
it("only totals complete expense days and subtracts each reversal on its posting day", () => {
  const original = {
    id: "a",
    amountMinor: "1250",
    reversed: true,
    reversalOfId: null,
    memo: "Rent",
    category: "RENT" as const,
  };
  const page: Page = {
    day: "2026-12-15",
    records: [original],
    nextCursor: "a",
  };
  const next: Page = {
    ...page,
    nextCursor: null,
    records: [{ ...original, id: "b", reversed: false, reversalOfId: "a" }],
  };
  expect(netExpenses(page)).toBeNull();
  expect(netExpenses(next)).toBe("-1250");
  expect(netExpenses(appendExpenses(page, next, "a"))).toBe("0");
  expect(() => appendExpenses(page, page, "a")).toThrow();
  expect(() =>
    appendExpenses(page, { ...next, day: "2026-12-16" }, "a"),
  ).toThrow();
});
it("never publishes a partial or mixed-currency margin", async () => {
  const page = await readServiceContribution(api(first), "a");
  expect(contributionTotals(page)).toEqual([]);
  const next = {
    ...first,
    hasMore: false,
    nextCursor: null,
    items: [
      row(99, "USD"),
      {
        ...row(100),
        commissionMinor: null,
        missingCommission: "1",
        contributionMinor: null,
      },
    ],
  };
  const all = await moreServiceContribution(api(next), "a", page);
  expect(contributionTotals(all)).toMatchObject([
    { currency: "TRY", completed: "101", contribution: null, incomplete: 1 },
    { currency: "USD", completed: "1", contribution: "7200", incomplete: 0 },
  ]);
});

it("counts a row with inconsistent currency precision only once", async () => {
  const page = await readServiceContribution(
    api({
      ...first,
      items: [
        row(1),
        {
          ...row(2),
          minorUnit: 3,
          contributionMinor: null,
          missingMaterials: "1",
          materialMinor: null,
        },
      ],
      hasMore: false,
      nextCursor: null,
    }),
    "a",
  );
  expect(contributionTotals(page)).toMatchObject([
    { currency: "TRY", completed: "2", incomplete: 1, contribution: null },
  ]);
});
