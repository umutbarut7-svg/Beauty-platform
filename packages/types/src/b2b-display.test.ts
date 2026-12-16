import { it, expect } from "vitest";
import { b2bEstimate, b2bPicture } from "./mvp-b2b.js";
const product = { price: "520.50", unit: "UNIT", currency: "TRY" } as const;
it("previews Turkish quantities without changing supplier prices", () => {
  expect(b2bEstimate(product, "3")).toBe("1.561,50 TRY");
  expect(b2bEstimate({ ...product, price: "0.01", unit: "ML" }, "0,5")).toBe(
    "0,01 TRY",
  );
  expect(
    b2bEstimate({ ...product, price: "9999999999.99" }, "999999999999"),
  ).toBe("9.999.999.999.980.000.000.000,01 TRY");
});
it("hides estimates for invalid units and amounts", () => {
  for (const input of ["", "0", "1,01", "-2", "1e5", "1.0001"])
    expect(b2bEstimate(product, input)).toBeUndefined();
});
it("never opens remote or non-JPEG thumbnail sources", () => {
  for (const data of [
    null,
    "",
    "https://example.org",
    "data:image/svg+xml",
    "/9j/" + "A".repeat(16384),
  ])
    expect(b2bPicture(data)).toBeUndefined();
  expect(b2bPicture("/9j/AAAA")).toBe("data:image/jpeg;base64,/9j/AAAA");
});

it("keeps stock edits scoped and distinguishes retaining, replacing and clearing a photo", async () => {
  const { editProduct } = await import("./business-inventory.js");
  const sent: unknown[] = [];
  const api = {
    async request<T>(path: string, method?: string, body?: unknown) {
      expect(path).toBe("/businesses/salon/products/p1");
      expect(method).toBe("PATCH");
      sent.push(body);
      return { id: "p1" } as T;
    },
  };
  const draft = {
    name: "Maske",
    price: "20",
    lowStockThreshold: "1",
    isPublic: false,
    isActive: true,
  };
  const item = {
    ...draft,
    id: "p1",
    revision: 4,
    unit: "UNIT" as const,
    sku: "A",
    brand: null,
    description: null,
    currency: "TRY",
    stockQuantity: "2",
  };
  for (const change of [
    {},
    { b2bThumbnail: "/9j/AAAA" },
    { b2bThumbnail: "" },
  ]) {
    await editProduct(api, "salon", item, { ...draft, ...change });
    expect(sent.at(-1)).toEqual({ ...draft, ...change, expectedRevision: 4 });
  }
});
