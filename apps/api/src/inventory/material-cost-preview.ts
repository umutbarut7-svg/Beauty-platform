type CostLine = {
  movementId: string;
  productId: string;
  quantity: string;
  unitCost: string | null;
  costCurrency: string | null;
};
type ChangedLine = { movementId: string; after: string };
const unavailable = { status: "UNAVAILABLE" } as const;

// Exact nano-major units: quantity has at most 3 decimal places and the
// captured unit cost at most 6. Never convert money to floating point.
function scaled(value: string, decimals: number, wholeDigits: number) {
  const pattern = new RegExp(
    "^\\d{1," + wholeDigits + "}(?:\\.\\d{1," + decimals + "})?$",
  );
  if (!pattern.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return (
    BigInt(whole!) * 10n ** BigInt(decimals) +
    BigInt(fraction.padEnd(decimals, "0"))
  );
}

export function materialCostPreview(
  currency: string,
  minorUnit: number | null,
  captured: CostLine[],
  changes: ChangedLine[],
) {
  if (
    !/^[A-Z]{3}$/.test(currency) ||
    minorUnit === null ||
    !Number.isInteger(minorUnit) ||
    minorUnit < 0 ||
    minorUnit > 6 ||
    !captured.length ||
    captured.length > 50 ||
    new Set(captured.map((line) => line.movementId)).size !== captured.length ||
    !changes.length ||
    new Set(changes.map((line) => line.movementId)).size !== changes.length ||
    changes.some(
      (line) => !captured.some((item) => item.movementId === line.movementId),
    )
  )
    return unavailable;
  const byProduct = new Map<string, { before: bigint; after: bigint }>();
  const proposed = new Map(
    changes.map((line) => [line.movementId, line.after]),
  );
  for (const line of captured) {
    const before = scaled(line.quantity, 3, 12);
    const after = scaled(proposed.get(line.movementId) ?? line.quantity, 3, 12);
    if (before === null || after === null) return unavailable;
    const unitCost =
      line.unitCost === null ? null : scaled(line.unitCost, 6, 10);
    // A zero-usage row has zero cost on both sides, even if historical cost
    // is absent. A positive quantity must have the original matching currency.
    if (
      (before > 0n || after > 0n) &&
      (unitCost === null || line.costCurrency !== currency)
    )
      return unavailable;
    const current = byProduct.get(line.productId) ?? { before: 0n, after: 0n };
    current.before += before * (unitCost ?? 0n);
    current.after += after * (unitCost ?? 0n);
    byProduct.set(line.productId, current);
  }
  // Round cumulative shares so the displayed per-product minor units sum
  // exactly to the appointment total. This matches the report's cumulative
  // appointment rounding, although product allocations are not service shares.
  const divisor = 10n ** BigInt(9 - minorUnit);
  const round = (value: bigint) => (value + divisor / 2n) / divisor;
  let before = 0n,
    after = 0n;
  const products = [...byProduct]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([productId, value]) => {
      const beforeMinor = round(before + value.before) - round(before);
      const afterMinor = round(after + value.after) - round(after);
      before += value.before;
      after += value.after;
      return {
        productId,
        beforeMinor: beforeMinor.toString(),
        afterMinor: afterMinor.toString(),
      };
    });
  return {
    status: "AVAILABLE" as const,
    currency,
    minorUnit,
    products,
    beforeMinor: round(before).toString(),
    afterMinor: round(after).toString(),
    deltaMinor: (round(after) - round(before)).toString(),
  };
}
