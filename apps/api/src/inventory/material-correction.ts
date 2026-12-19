import { BadRequestException, ConflictException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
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

// The same exact-quantity plan is used in preview and in the serializable
// correction transaction; a prior corrected quantity may be zero.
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
  const plan = {
    lines,
    products,
    available: products.every((p) => p.available),
  };
  return { ...plan, available: correctionMovementOrder(plan) !== null };
}

type CorrectionPlan = {
  lines: {
    movementId: string;
    productId: string;
    serviceId: string;
    unit: Unit;
    before: string;
    after: string;
    direction: "IN" | "OUT";
    difference: string;
  }[];
  products: {
    productId: string;
    unit: Unit;
    stockBefore: string;
    stockAfter: string;
    expectedRevision: number;
    available: boolean;
  }[];
  available: boolean;
};
/** Deterministic per-product order with every intermediate stock balance valid.
 * Net balance alone cannot authorize a negative/overflowing intermediate move. */
export function correctionMovementOrder(plan: CorrectionPlan) {
  if (!plan.available) return null;
  const steps: (CorrectionPlan["lines"][number] & { stockAfter: string })[] =
    [];
  for (const product of plan.products) {
    let balance = mil(product.stockBefore, product.unit);
    const pending = plan.lines
      .filter((line) => line.productId === product.productId)
      .sort((a, b) => a.movementId.localeCompare(b.movementId, "en"));
    while (pending.length) {
      const index = pending.findIndex((line) => {
        const after =
          balance +
          (line.direction === "IN" ? 1n : -1n) *
            mil(line.difference, product.unit);
        return after >= 0n && after <= max;
      });
      if (index < 0) return null;
      const line = pending.splice(index, 1)[0]!;
      balance +=
        (line.direction === "IN" ? 1n : -1n) *
        mil(line.difference, product.unit);
      steps.push({ ...line, stockAfter: display(balance) });
    }
    if (display(balance) !== product.stockAfter) return null;
  }
  return steps;
}

export function materialRecord(
  value: Prisma.JsonValue | undefined,
): Prisma.JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value
    : undefined;
}

/** A revision contains quantity and balance snapshots only. Brand, shade and
 * product/service/staff identity always come from the immutable first receipt. */
export function effectiveMaterialReceipt(
  original: Prisma.JsonValue | undefined,
  correction: Prisma.JsonValue | undefined,
  includeZero = false,
): Prisma.JsonValue | undefined {
  if (correction === undefined) return original;
  const base = materialRecord(original),
    revision = materialRecord(correction);
  const invalid = () =>
    new ConflictException("Material correction receipt is inconsistent");
  if (
    !base ||
    !revision ||
    base.kind !== "APPOINTMENT_CONSUMPTION" ||
    typeof base.operationId !== "string" ||
    revision.kind !== "APPOINTMENT_CONSUMPTION_CORRECTION" ||
    revision.appointmentId !== base.appointmentId ||
    revision.originalOperationId !== base.operationId ||
    typeof revision.operationId !== "string" ||
    typeof revision.revision !== "number" ||
    !Number.isSafeInteger(revision.revision) ||
    revision.revision < 1 ||
    typeof revision.createdAt !== "string" ||
    !Number.isFinite(Date.parse(revision.createdAt)) ||
    !Array.isArray(base.items) ||
    !Array.isArray(revision.items) ||
    !base.items.length ||
    base.items.length > 50 ||
    revision.items.length !== base.items.length
  )
    throw invalid();
  const quantities = new Map<string, Prisma.JsonObject>();
  for (const item of revision.items) {
    const line = materialRecord(item);
    if (
      !line ||
      typeof line.movementId !== "string" ||
      quantities.has(line.movementId) ||
      typeof line.quantity !== "string" ||
      typeof line.quantityAfter !== "string" ||
      !QUANTITY.test(line.quantity) ||
      !QUANTITY.test(line.quantityAfter)
    )
      throw invalid();
    quantities.set(line.movementId, line);
  }
  const seen = new Set<string>();
  const items = base.items.flatMap((item) => {
    const line = materialRecord(item);
    if (
      !line ||
      typeof line.movementId !== "string" ||
      seen.has(line.movementId) ||
      typeof line.quantity !== "string" ||
      !QUANTITY.test(line.quantity) ||
      !(line.unit === "UNIT" || line.unit === "G" || line.unit === "ML")
    )
      throw invalid();
    seen.add(line.movementId);
    const corrected = quantities.get(line.movementId);
    if (
      !corrected ||
      typeof corrected.quantity !== "string" ||
      typeof corrected.quantityAfter !== "string" ||
      mil(line.quantity, line.unit) <= 0n
    )
      throw invalid();
    const amount = mil(corrected.quantity, line.unit);
    mil(corrected.quantityAfter, line.unit);
    return amount > 0n || includeZero
      ? [
          {
            ...line,
            quantity: corrected.quantity,
            quantityAfter: corrected.quantityAfter,
            originalQuantity: line.quantity,
          },
        ]
      : [];
  });
  return {
    ...base,
    operationId: revision.operationId,
    originalOperationId: base.operationId,
    correctionRevision: revision.revision,
    correctedAt: revision.createdAt,
    noMaterials: items.length === 0,
    items,
  };
}
