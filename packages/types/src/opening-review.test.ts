import { it, expect } from "vitest";
import { openingCountReview, parseCashDesk } from "./finance/financial-cash.js";
const shift = {
  id: "s1",
  businessId: "b",
  openedAt: "2026-01-01T08:00:00Z",
  closedAt: "2026-01-01T18:00:00Z",
  currency: "TRY",
  openingMinor: "50",
  expectedClosingMinor: "10200",
  countedClosingMinor: "10000",
  closingVarianceMinor: "-200",
};
const desk = parseCashDesk(
  {
    businessId: "b",
    currency: "TRY",
    current: null,
    lastClosed: shift,
    movements: [],
  },
  "b",
);
it("compares only with physical cash, not the prior expected balance", () => {
  expect(openingCountReview(desk, "100,00")).toContain("eşleşiyor");
  expect(openingCountReview(desk, "99,99")).toMatch(/0,01 daha az/);
  expect(openingCountReview(desk, "102")).toMatch(/2,00 daha fazla/);
  expect(openingCountReview(desk, "0")).toContain("100,00 daha az");
});
it("keeps missing or incompatible cash history distinct from a zero balance", () => {
  expect(openingCountReview({ ...desk, lastClosed: null }, "0")).toContain(
    "sayımı yok",
  );
  expect(
    openingCountReview(
      { ...desk, lastClosed: { ...desk.lastClosed!, currency: "USD" } },
      "100",
    ),
  ).toContain("farklı para");
  expect(
    openingCountReview({ ...desk, current: desk.lastClosed }, "100"),
  ).toBeNull();
  expect(openingCountReview(desk, "-1")).toContain("biçiminde");
  expect(openingCountReview(desk, "")).toBeNull();
});
it("retains single kurus differences beyond floating point precision", () => {
  expect(
    openingCountReview(
      {
        ...desk,
        lastClosed: {
          ...desk.lastClosed!,
          countedClosingMinor: "9007199254740992",
        },
      },
      "90071992547409,93",
    ),
  ).toContain("0,01 daha fazla");
});
