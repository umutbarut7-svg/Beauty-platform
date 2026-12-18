import { it, expect } from "vitest";
import { orderInput, orderSummary } from "./product-order-value.js";
const first = {
  productId: "serum",
  quantity: 3,
  price: "10.01",
  name: "Serum",
};
const second = {
  productId: "cream",
  quantity: 1,
  price: "0.05",
  name: "Cream",
};
it("binds the replay key to the tenant and exact cart regardless of item order", () => {
  const hash = (items: (typeof first)[], tenant = "shop") =>
    orderInput(tenant, "TRY", items).requestHash;
  const original = hash([first, second]);
  expect(original).toBe(hash([second, first]));
  expect(original).not.toBe(hash([first, second], "elsewhere"));
  expect(original).not.toBe(hash([first, { ...second, price: "0.06" }]));
  expect(() => hash([first, first])).toThrow();
  expect(() => hash([])).toThrow();
  expect(() => hash([{ ...first, price: "0.001" }])).toThrow();
  expect(() => hash([{ ...first, quantity: 0 }])).toThrow();
  expect(() =>
    hash(
      Array.from({ length: 21 }, (_, index) => ({
        ...first,
        productId: String(index),
      })),
    ),
  ).toThrow();
});
it("sums kuruş exactly and derives returns by product, independent of line sorting", () => {
  const cart = [first, second];
  const lines = [{ referenceId: second.productId, returns: [{ quantity: 1 }] }];
  const partial = orderSummary(cart, "DELIVERED", lines);
  expect(partial).toMatchObject({
    status: "PARTIALLY_RETURNED",
    total: "30.08",
    products: [{ returnedQuantity: 0 }, { returnedQuantity: 1 }],
  });
  lines.push({
    referenceId: first.productId,
    returns: [{ quantity: 2 }, { quantity: 1 }],
  });
  expect(orderSummary(cart, "DELIVERED", lines).status).toBe("RETURNED");
  expect(orderSummary(cart, "CANCELLED", []).status).toBe("CANCELLED");
});

it("binds the replay hash and receipt to the selected product variant", () => {
  const selected = { ...first, expectedVariant: "a".repeat(64) };
  expect(orderInput("shop", "TRY", [selected]).requestHash).not.toBe(
    orderInput("shop", "TRY", [
      { ...selected, expectedVariant: "b".repeat(64) },
    ]).requestHash,
  );
  expect(
    orderSummary([{ ...selected, variantLabel: "Gold · T-01" }], "PENDING", [])
      .products,
  ).toMatchObject([
    { expectedVariant: selected.expectedVariant, variantLabel: "Gold · T-01" },
  ]);
});
