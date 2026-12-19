import { publicProductVariant } from "../inventory/public-product-variant.js";
import { Prisma } from "@prisma/client";
import { it, expect, vi, afterEach } from "vitest";
import {
  serviceExtras,
  validateExtras,
  productRequests,
} from "./booking-basket.js";
afterEach(() => {
  vi.unstubAllEnvs();
});
it("rejects duplicate services and limits each visit to four distinct services", () => {
  expect(() => validateExtras("s", ["s"])).toThrow();
  expect(() => validateExtras("s", ["a", "a"])).toThrow();
  expect(() => validateExtras("s", ["a", "b", "c", "d"])).toThrow();
});
it("uses staff pricing, buffers and duration only for matching assignments", async () => {
  const findMany = vi.fn().mockResolvedValue([
    {
      serviceId: "b",
      customPrice: new Prisma.Decimal("12.35"),
      customDurationMinutes: 15,
      service: {
        name: "Care",
        bufferBeforeMinutes: 5,
        bufferAfterMinutes: 10,
        price: "20",
        durationMinutes: 30,
      },
    },
  ]);
  const db = { staffProfileService: { findMany } } as never;
  const add = await serviceExtras(db, "tenant", "staff", "a", ["b"], "TRY");
  expect(add.minutes).toBe(30);
  expect(add.amount.toString()).toBe("12.35");
  expect(findMany.mock.calls[0]![0].where).toMatchObject({
    businessId: "tenant",
    staffId: "staff",
    service: {
      currency: "TRY",
      businessId: "tenant",
      isActive: true,
      isBookable: true,
    },
  });
  await expect(
    serviceExtras(db, "tenant", "staff", "a", ["b", "c"], "TRY"),
  ).rejects.toThrow();
});
it("does not reserve stock and refuses disabled, unavailable, repriced and duplicate products", async () => {
  const findMany = vi.fn().mockResolvedValue([
    {
      id: "p",
      name: "Gold",
      price: new Prisma.Decimal("10"),
      stockQuantity: new Prisma.Decimal("2"),
    },
  ]);
  const db = { catalogProduct: { findMany } } as never;
  const line = { productId: "p", quantity: 2, price: "10.00" };
  const read = (lines: (typeof line)[]) =>
    productRequests(db, "tenant", "TRY", lines);
  vi.stubEnv("MVP_INVENTORY_ENABLED", "false");
  await expect(read([line])).rejects.toThrow();
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  expect(await read([line])).toEqual([
    { ...line, name: "Gold", currency: "TRY" },
  ]);
  expect(findMany.mock.calls[0]![0].where).toMatchObject({
    businessId: "tenant",
    isActive: true,
    isPublic: true,
    currency: "TRY",
    unit: "UNIT",
  });
  await expect(read([{ ...line, price: "9" }])).rejects.toThrow();
  await expect(read([{ ...line, quantity: 3 }])).rejects.toThrow();
  await expect(read([line, line])).rejects.toThrow();
});

it("binds new requested products to their published variant independently of price and quantity", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const product = {
    id: "p",
    sku: "GOLD",
    brand: "Example",
    colorCode: "T-01",
    modelName: "Micro",
    seriesName: "Gold",
    lengthCm: "50-65",
    unit: "UNIT" as const,
    name: "Synthetic",
    stockQuantity: new Prisma.Decimal(2),
    price: new Prisma.Decimal(10),
  };
  const variant = publicProductVariant(product);
  const findMany = vi.fn().mockResolvedValue([product]);
  const db = { catalogProduct: { findMany } } as never;
  const line = {
    productId: product.id,
    quantity: 1,
    price: "10.00",
    expectedVariant: variant.variantKey,
  };
  expect(await productRequests(db, "tenant", "TRY", [line])).toMatchObject([
    { ...line, variantLabel: variant.variantLabel },
  ]);
  findMany.mockResolvedValue([{ ...product, colorCode: "T-02" }]);
  await expect(productRequests(db, "tenant", "TRY", [line])).rejects.toThrow(
    "Product variant changed",
  );
});
