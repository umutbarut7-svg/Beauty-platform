import { describe, expect, it } from "vitest";
import { parseProduct, physicalStockCount } from "./business-inventory.js";

const row = {
  id: "product",
  businessId: "business",
  sku: "SAMPLE",
  name: "Synthetic",
  brand: null,
  description: null,
  price: "125.50",
  currency: "TRY",
  unit: "G",
  stockQuantity: "950.125",
  lowStockThreshold: "20",
  isActive: true,
  isPublic: false,
  revision: 17,
  packageNetQuantity: "450",
};
const product = parseProduct(row, "business");
describe("physical count reconciliation using existing audited stock movement", () => {
  it("counts sealed and loose product and sends only the exact delta with the original revision", () => {
    const result = physicalStockCount("business", product, {
      wholePackages: "2",
      looseQuantity: "40,25",
    });
    expect(result).toMatchObject({
      before: "950.125",
      counted: "940.250",
      command: {
        direction: "OUT",
        quantity: "9.875",
        expectedAfter: "940.250",
        expectedRevision: 17,
        businessId: "business",
        productId: "product",
        idempotencyKey: "web-stock:product:17",
      },
    });
    expect(result.command?.reason).toContain("2 paket × 450.000 + 40.250 açık");
    expect(result.command).not.toHaveProperty("packaging");
  });
  it("handles a real zero count, a matching count and a positive difference without inventing movements", () => {
    expect(
      physicalStockCount("business", product, { total: "0" }),
    ).toMatchObject({
      counted: "0.000",
      command: {
        direction: "OUT",
        quantity: "950.125",
        expectedAfter: "0.000",
      },
    });
    expect(
      physicalStockCount("business", product, {
        wholePackages: "0",
        looseQuantity: "0",
      }).counted,
    ).toBe("0.000");
    expect(
      physicalStockCount("business", product, { total: "950,125" }).command,
    ).toBeNull();
    expect(
      physicalStockCount("business", product, { total: "951" }).command,
    ).toMatchObject({
      direction: "IN",
      quantity: "0.875",
      expectedAfter: "951.000",
    });
  });
  it("rejects foreign or inactive products, implicit/negative/fractional count errors and overflows", () => {
    const pieces = parseProduct(
      { ...row, unit: "UNIT", stockQuantity: "10", packageNetQuantity: null },
      "business",
    );
    expect(() =>
      physicalStockCount("foreign", product, { total: "10" }),
    ).toThrow();
    expect(() =>
      physicalStockCount(
        "business",
        { ...product, isActive: false },
        { total: "10" },
      ),
    ).toThrow();
    for (const total of ["", "-1", "1e3", "1,0000", "1000000000000"])
      expect(() =>
        physicalStockCount("business", product, { total }),
      ).toThrow();
    expect(() =>
      physicalStockCount("business", pieces, { total: "1.5" }),
    ).toThrow();
    expect(() =>
      physicalStockCount("business", pieces, {
        wholePackages: "1",
        looseQuantity: "0",
      }),
    ).toThrow();
    expect(() =>
      physicalStockCount("business", product, {
        wholePackages: "",
        looseQuantity: "0",
      }),
    ).toThrow();
    expect(() =>
      physicalStockCount("business", product, {
        wholePackages: "999999999999",
        looseQuantity: "0",
      }),
    ).toThrow();
  });
});
