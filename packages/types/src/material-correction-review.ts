import type {
  MaterialCorrectionHistory,
  MaterialCorrectionPreview,
} from "./material-corrections.js";

type Cost = Extract<
  NonNullable<MaterialCorrectionPreview["costPreview"]>,
  { status: "AVAILABLE" }
>;
export type CorrectionReviewGroup = {
  productId: string;
  item: MaterialCorrectionHistory["items"][number] | undefined;
  lines: Array<{
    line: MaterialCorrectionPreview["lines"][number];
    serviceName: string | undefined;
  }>;
  stock?: MaterialCorrectionPreview["products"][number];
  cost?: Cost["products"][number];
};

// Group only for presentation. Never recalculate quantities, consolidate
// distinct SKUs, or replace the confirmed server preview with derived data.
export function correctionReviewGroups(
  state: Pick<MaterialCorrectionHistory, "items">,
  preview: Pick<
    MaterialCorrectionPreview,
    "lines" | "products" | "costPreview"
  >,
) {
  const groups = new Map<string, CorrectionReviewGroup>();
  function group(productId: string) {
    let current = groups.get(productId);
    if (!current) {
      current = {
        productId,
        item: state.items.find((item) => item.productId === productId),
        lines: [],
      };
      groups.set(productId, current);
    }
    return current;
  }
  for (const line of preview.lines) {
    group(line.productId).lines.push({
      line,
      serviceName: state.items.find(
        (item) => item.movementId === line.movementId,
      )?.serviceName,
    });
  }
  for (const stock of preview.products) group(stock.productId).stock = stock;
  // The authorized cost projection also contains products not changed in this
  // correction. Keep them visible without pretending that stock was previewed.
  if (preview.costPreview?.status === "AVAILABLE")
    for (const cost of preview.costPreview.products)
      group(cost.productId).cost = cost;
  return [...groups.values()];
}
