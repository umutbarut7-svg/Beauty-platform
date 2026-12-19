import { expect, it } from "vitest";
import { inventoryAccess } from "./inventory-access";
it("requires inventory rights even for a finance manager resuming an opening", () => {
  for (const scope of [{}, { canReadFinance: true, canWriteFinance: true }]) {
    const access = inventoryAccess(scope);
    expect(access.canImport([{}])).toBe(false);
    expect(access.canImport([{ unitCost: "1" }])).toBe(false);
    expect(access.writeCost).toBe(false);
  }
});
it("does not authorize a mixed batch from read-only financial access or a zero cost", () => {
  const access = inventoryAccess({
    canManageInventory: true,
    canReadFinance: true,
  });
  expect(access.readCost).toBe(true);
  expect(access.canImport([{}])).toBe(true);
  expect(access.canImport([{}, { unitCost: "0" }])).toBe(false);
  expect(access.canImport([{ unitCost: "0.000001" }])).toBe(false);
});
it("keeps cost visibility separate from submission and checks a pending batch after a role change", () => {
  const batch = [{ unitCost: "2.5" }];
  const access = inventoryAccess({
    canManageInventory: true,
    canWriteFinance: true,
  });
  expect(access.canImport(batch)).toBe(true);
  expect(access.readCost).toBe(false);
  expect(inventoryAccess({ canManageInventory: true }).canImport(batch)).toBe(
    false,
  );
  expect(access.canImport([])).toBe(false);
});
