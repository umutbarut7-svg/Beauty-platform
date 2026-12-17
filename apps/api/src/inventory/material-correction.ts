import { BadRequestException, ConflictException } from "@nestjs/common";
import { QUANTITY } from "./inventory-quantities.js";

type Unit = "UNIT" | "G" | "ML";
type CapturedLine = {
  movementId: string;
  productId: string;
  serviceId: string;
  unit: Unit;
  quantity: string;
};
type Balance = {
  id: string;
  stockQuantity: string;
  revision: number;
};
export type CorrectionLine = { movementId: string; quantity: string };

const max = 999999999999999n;
function mil(value: string, unit: Unit) {
  if (!QUANTITY.test(value))
    throw new BadRequestException("Invalid material correction quantity");
  const [whole, fractional = ""] = value.split(".");
  const result = BigInt(whole!) * 1000n + BigInt(fractional.padEnd(3, "0"));
  if (result > max || (unit === "UNIT" && result % 1000n !== 0n))
    throw new BadRequestException("Invalid material correction unit quantity");
  return result;
}
function display(value: bigint) {
  const absolute = value < 0n ? -value : value;
  const decimal = (absolute % 1000n)
    .toString()
    .padStart(3, "0")
    .replace(/0+$/, "");
  return (
    (value < 0n ? "-" : "") +
    (absolute / 1000n).toString() +
    (decimal ? "." + decimal : "")
  );
}

// Preview only. A corrected receipt and each signed stock movement must be
// committed together before any correction is offered for confirmation.
export function planMaterialCorrection(
  captured: CapturedLine[],
  proposed: CorrectionLine[],
  balances: Balance[],
) {
  if (
    !proposed.length ||
    proposed.length > 50 ||
    new Set(proposed.map((v) => v.movementId)).size !== proposed.length
  )
    throw new BadRequestException("Select each captured material at most once");
  const originals = new Map(captured.map((v) => [v.movementId, v]));
  if (originals.size !== captured.length)
    throw new ConflictException("Captured material receipt is inconsistent");
  const current = new Map(balances.map((v) => [v.id, v]));
  const differences = new Map<string, { unit: Unit; delta: bigint }>();
  const lines = proposed.flatMap((v) => {
    const original = originals.get(v.movementId);
    if (!original)
      throw new ConflictException("Material is not in the captured receipt");
    const before = mil(original.quantity, original.unit);
    if (before <= 0n)
      throw new ConflictException("Captured material quantity is invalid");
    const after = mil(v.quantity, original.unit);
    const delta = before - after;
    if (delta === 0n) return [];
    const existing = differences.get(original.productId);
    if (existing && existing.unit !== original.unit)
      throw new ConflictException("Captured material units differ");
    differences.set(original.productId, {
      unit: original.unit,
      delta: (existing?.delta ?? 0n) + delta,
    });
    return [
      {
        movementId: original.movementId,
        productId: original.productId,
        serviceId: original.serviceId,
        unit: original.unit,
        before: display(before),
        after: display(after),
        direction: delta > 0n ? ("IN" as const) : ("OUT" as const),
        difference: display(delta > 0n ? delta : -delta),
      },
    ];
  });
  if (!lines.length)
    throw new BadRequestException("Material correction has no changes");
  const products = [...differences]
    .sort(([a], [b]) => a.localeCompare(b, "en"))
    .map(([id, { unit, delta }]) => {
      const balance = current.get(id);
      if (!balance)
        throw new ConflictException("Material balance not available");
      const before = mil(balance.stockQuantity, unit);
      const after = before + delta;
      return {
        productId: id,
        unit,
        stockBefore: display(before),
        stockAfter: display(after),
        expectedRevision: balance.revision,
        available: after >= 0n && after <= max,
      };
    });
  return { lines, products, available: products.every((p) => p.available) };
}
