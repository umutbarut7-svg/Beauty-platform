import { expect, it } from "vitest";
import { businessInventory } from "@beauty-platform/types";
import { supplyReview, recountSupply } from "./supply-count";
const source = "A\tSample\t10000\t1\t3\nB\tPiece\t2\t1\tADET";
it("separates unit-cost rounding from physical variance and preserves baseline across edits", () => {
  const start = supplyReview(businessInventory.previewSupplyOpening(source));
  expect(start).toMatchObject({
    rounding: "-0,01 TL",
    deltaMinor: "0",
    changed: 0,
  });
  const open = recountSupply(source, "A", "10000", "1.5");
  const first = supplyReview(open, start.origin);
  expect(first).toMatchObject({
    deltaMinor: "50",
    rounding: "-0,01 TL",
    changed: 1,
  });
  const second = recountSupply(open.input, "B", "1", "");
  expect(supplyReview(second, first.origin)).toMatchObject({
    deltaMinor: "-50",
    changed: 2,
  });
  expect(supplyReview(second)).toMatchObject({ deltaMinor: "0", changed: 0 });
});
it("keeps offsetting discrepancies visible even with zero net variance", () => {
  const start = supplyReview(businessInventory.previewSupplyOpening(source));
  const less = recountSupply(source, "A", "9999", "");
  const more = recountSupply(less.input, "B", "3", "");
  expect(supplyReview(more, start.origin)).toMatchObject({
    deltaMinor: "0",
    changed: 2,
  });
  expect(
    supplyReview(recountSupply(less.input, "A", "10000", ""), start.origin),
  ).toMatchObject({ deltaMinor: "0", changed: 0 });
});
