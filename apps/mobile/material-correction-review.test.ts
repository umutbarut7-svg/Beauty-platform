import { expect, it } from "vitest";
import type {
  MaterialCorrectionHistory,
  MaterialCorrectionPreview,
} from "@beauty-platform/types";
import { correctionReviewGroups } from "./material-correction-review";
import { materialLabel } from "./material-label";

const item = (
  productId: string,
  movementId: string,
  colorCode: string,
  serviceName: string,
): MaterialCorrectionHistory["items"][number] => ({
  productId,
  movementId,
  serviceId: serviceName,
  serviceName,
  productName: "Synthetic colour",
  sku: productId,
  colorCode,
  unit: "G",
  quantity: "45",
  originalQuantity: "45",
  quantityAfter: "170",
});
const items = [
  item("a", "m1", "7.1", "Colour"),
  item("a", "m2", "7.1", "Toner"),
  item("b", "m3", "8.1", "Colour"),
];
const difference = (
  i: (typeof items)[number],
): MaterialCorrectionPreview["lines"][number] => ({
  productId: i.productId,
  movementId: i.movementId,
  serviceId: i.serviceId,
  unit: "G",
  before: "45",
  after: "40",
  difference: "5",
  direction: "IN",
});
const stock = {
  productId: "a",
  unit: "G" as const,
  stockBefore: "170",
  stockAfter: "180",
  expectedRevision: 1,
  available: true,
};
it("groups two services of one SKU without merging a different colour or dropping unchanged cost", () => {
  const costPreview = {
    status: "AVAILABLE" as const,
    currency: "TRY",
    minorUnit: 2,
    products: [
      { productId: "a", beforeMinor: "1800", afterMinor: "1600" },
      { productId: "b", beforeMinor: "900", afterMinor: "900" },
    ],
    beforeMinor: "2700",
    afterMinor: "2500",
    deltaMinor: "-200",
  };
  const lines = [difference(items[0]!), difference(items[1]!)];
  const groups = correctionReviewGroups(
    { items },
    { lines, products: [stock], costPreview },
  );
  expect(groups.map((g) => g.productId)).toEqual(["a", "b"]);
  expect(groups[0]).toMatchObject({
    stock,
    cost: costPreview.products[0],
    lines: [
      { line: lines[0], serviceName: "Colour" },
      { line: lines[1], serviceName: "Toner" },
    ],
  });
  expect(groups[1]).toMatchObject({ lines: [], cost: costPreview.products[1] });
  expect(groups[1]).not.toHaveProperty("stock");
  expect(groups.map((g) => materialLabel(g.item))).toEqual([
    "Synthetic colour · 7.1 · a",
    "Synthetic colour · 8.1 · b",
  ]);
});
it("never infers cost for missing/denied permission or an invalid cost preview", () => {
  const lines = [difference(items[0]!)];
  for (const costPreview of [undefined, { status: "UNAVAILABLE" as const }]) {
    const groups = correctionReviewGroups(
      { items },
      {
        lines,
        products: [{ ...stock, available: false }],
        ...(costPreview ? { costPreview } : {}),
      },
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]?.stock?.available).toBe(false);
    expect(groups[0]).not.toHaveProperty("cost");
  }
});
