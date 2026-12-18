import { expect, it } from "vitest";
import { reviewPreparedOpening, type Recovery } from "./cash-recovery.js";
import { type CashSnapshot } from "./financial-cash.js";
const previous = {
  id: "previous",
  currency: "TRY",
  openedAt: "2026-12-01T09:00:00Z",
  openingMinor: "0",
  expectedClosingMinor: "999",
  countedClosingMinor: "1001",
  closingVarianceMinor: "2",
};
const desk: CashSnapshot = {
  current: null,
  lastClosed: previous,
  currency: "TRY",
  movements: [],
};
const op: Recovery = {
  id: "op",
  requestId: "key",
  createdAt: previous.openedAt,
  status: "PREPARED",
  command: { kind: "open", amountMinor: "1001", lastClosedId: "previous" },
};
it("reconstructs the review from immutable cents and the actual count on another device", () => {
  expect(reviewPreparedOpening(desk, op)?.message).toMatch(/eşleşiyor/);
  const first = {
    ...op,
    command: { kind: "open" as const, amountMinor: "0", lastClosedId: null },
  };
  expect(
    reviewPreparedOpening({ ...desk, lastClosed: null }, first),
  ).toMatchObject({
    blocked: false,
    message: expect.stringContaining("sayımı yok"),
  });
  expect(reviewPreparedOpening(desk, first)?.blocked).toBe(true);
});
it("blocks mismatched and legacy preparations but preserves dispatched recovery", () => {
  for (const snapshot of [
    null,
    { ...desk, currency: "USD" },
    { ...desk, current: previous },
    { ...desk, lastClosed: { ...previous, id: "new" } },
  ]) {
    expect(reviewPreparedOpening(snapshot, op)?.blocked).toBe(true);
    expect(
      reviewPreparedOpening(snapshot, { ...op, status: "DISPATCHED" }),
    ).toBeNull();
  }
  expect(
    reviewPreparedOpening(desk, {
      ...op,
      command: { kind: "open", amountMinor: "1001" },
    })?.blocked,
  ).toBe(true);
});
