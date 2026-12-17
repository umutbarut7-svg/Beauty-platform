import { expect, it, vi } from "vitest";
import {
  packageQuantity,
  prepareStockMovement,
  postStockMovement,
  type ScopedProduct,
} from "./business-inventory.js";
const product: ScopedProduct = {
  id: "p",
  businessId: "b",
  sku: "TEST",
  name: "Synthetic tube",
  brand: null,
  description: null,
  price: "1",
  currency: "TRY",
  unit: "G",
  stockQuantity: "5",
  lowStockThreshold: "1",
  isActive: true,
  isPublic: false,
  revision: 3,
  packageNetQuantity: "25",
};
it("converts sealed count plus explicitly measured partial contents with exact decimal arithmetic", () => {
  const result = packageQuantity(product, "2", "5,125");
  expect(result).toEqual({
    quantity: "55.125",
    packaging: {
      netQuantity: "25.000",
      wholePackages: "2",
      looseQuantity: "5.125",
    },
  });
  expect(packageQuantity(product, "0", "0.125").quantity).toBe("0.125");
  expect(() =>
    packageQuantity({ ...product, packageNetQuantity: null }, "2", "0"),
  ).toThrow();
  expect(() =>
    packageQuantity({ ...product, unit: "UNIT" }, "2", "0"),
  ).toThrow();
  expect(() => packageQuantity(product, "1.5", "0")).toThrow();
  expect(() => packageQuantity(product, "0", "0")).toThrow();
  expect(() =>
    prepareStockMovement("b", product, {
      direction: "OUT",
      quantity: result.quantity,
      packaging: result.packaging,
      reason: "Required",
    }),
  ).toThrow();
});
it("requires the exact packaging conversion in stock command and receipt, not an estimate", async () => {
  const result = packageQuantity(product, "2", "5.125");
  expect(() =>
    prepareStockMovement("b", product, {
      direction: "IN",
      quantity: "55.124",
      packaging: result.packaging,
      reason: "Measured",
    }),
  ).toThrow();
  const command = prepareStockMovement("b", product, {
    direction: "IN",
    ...result,
    reason: "Measured",
  });
  const response = {
    businessId: "b",
    productId: "p",
    movementId: "m",
    expectedRevision: 3,
    direction: "IN",
    unit: "G",
    quantity: "55.125",
    quantityAfter: "60.125",
    reason: "Measured",
    packaging: {
      netQuantity: "25",
      wholePackages: "2",
      looseQuantity: "5.125",
    },
  };
  const api = {
    request: vi
      .fn()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce({
        ...response,
        packaging: { ...response.packaging, looseQuantity: "5.124" },
      }),
  };
  expect(await postStockMovement(api, "b", command)).toEqual({
    id: "m",
    quantityAfter: "60.125",
  });
  expect(api.request).toHaveBeenCalledWith(
    "/businesses/b/products/p/movements",
    "POST",
    expect.objectContaining({ packaging: result.packaging }),
  );
  await expect(postStockMovement(api, "b", command)).rejects.toThrow();
});
