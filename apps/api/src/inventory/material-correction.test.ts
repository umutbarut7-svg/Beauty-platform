import { describe, expect, it } from "vitest";
import { planMaterialCorrection } from "./material-correction.js";

const lines = [
  {
    movementId: "m1",
    productId: "p1",
    serviceId: "s1",
    unit: "G" as const,
    quantity: "45.125",
  },
  {
    movementId: "m2",
    productId: "p1",
    serviceId: "s2",
    unit: "G" as const,
    quantity: "10.375",
  },
  {
    movementId: "m3",
    productId: "p2",
    serviceId: "s1",
    unit: "UNIT" as const,
    quantity: "200",
  },
];
const balance = [
  { id: "p1", stockQuantity: "170", revision: 3 },
  { id: "p2", stockQuantity: "2", revision: 7 },
];
describe("material difference preview", () => {
  it("keeps service lines distinct while reconciling identical stock products exactly", () => {
    const plan = planMaterialCorrection(
      lines,
      [
        { movementId: "m1", quantity: "40" },
        { movementId: "m2", quantity: "15.501" },
      ],
      balance,
    );
    expect(plan.lines).toMatchObject([
      {
        movementId: "m1",
        serviceId: "s1",
        before: "45.125",
        after: "40",
        direction: "IN",
        difference: "5.125",
      },
      {
        movementId: "m2",
        serviceId: "s2",
        before: "10.375",
        after: "15.501",
        direction: "OUT",
        difference: "5.126",
      },
    ]);
    expect(plan.products).toEqual([
      {
        productId: "p1",
        unit: "G",
        stockBefore: "170",
        stockAfter: "169.999",
        expectedRevision: 3,
        available: true,
      },
    ]);
    expect(plan.available).toBe(true);
  });
  it("supports zero corrected consumption and flags insufficient or overflowing physical balance", () => {
    expect(
      planMaterialCorrection(
        lines,
        [{ movementId: "m3", quantity: "0" }],
        balance,
      ).products[0],
    ).toMatchObject({ stockAfter: "202", available: true });
    expect(
      planMaterialCorrection(
        lines,
        [{ movementId: "m3", quantity: "203" }],
        balance,
      ),
    ).toMatchObject({
      available: false,
      products: [{ stockAfter: "-1", available: false }],
    });
    expect(
      planMaterialCorrection(
        lines,
        [{ movementId: "m3", quantity: "199" }],
        [{ id: "p2", stockQuantity: "999999999999", revision: 7 }],
      ),
    ).toMatchObject({ available: false });
  });
  it("rejects unrecognized, duplicate, unchanged and fractional unit corrections", () => {
    const run = (proposed: { movementId: string; quantity: string }[]) =>
      planMaterialCorrection(lines, proposed, balance);
    expect(() => run([{ movementId: "other", quantity: "2" }])).toThrow();
    expect(() =>
      run([
        { movementId: "m3", quantity: "2" },
        { movementId: "m3", quantity: "3" },
      ]),
    ).toThrow();
    expect(() => run([{ movementId: "m3", quantity: "200" }])).toThrow();
    expect(() => run([{ movementId: "m3", quantity: "200.1" }])).toThrow();
    expect(() => run([{ movementId: "m1", quantity: "0.0001" }])).toThrow();
  });
});
