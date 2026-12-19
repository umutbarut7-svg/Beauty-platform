import "reflect-metadata";
import { Prisma } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InventoryService } from "./inventory.service.js";
import { PermissionsService } from "../auth/permissions.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
afterEach(() => vi.unstubAllEnvs());
it("scopes public product search to active published inventory and escapes LIKE metacharacters", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const findMany = vi.fn().mockResolvedValue([]);
  const findFirst = vi.fn().mockResolvedValue({ id: "salon-a" });
  const service = new InventoryService(
    { business: { findFirst }, catalogProduct: { findMany } } as never,
    {} as never,
  );
  await expect(
    service.publicCatalog("salon-a", "cursor", "  100%_  "),
  ).resolves.toEqual({ items: [], nextCursor: null });
  expect(findFirst).toHaveBeenCalledWith({
    where: { id: "salon-a", isPublic: true, status: "ACTIVE" },
    select: { id: true },
  });
  expect(findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      where: {
        businessId: "salon-a",
        isActive: true,
        isPublic: true,
        id: { gt: "cursor" },
        OR: [
          { name: { contains: "100\\%\\_", mode: "insensitive" } },
          { brand: { contains: "100\\%\\_", mode: "insensitive" } },
          { sku: { equals: "100%_", mode: "insensitive" } },
          { colorCode: { contains: "100\\%\\_", mode: "insensitive" } },
          { modelName: { contains: "100\\%\\_", mode: "insensitive" } },
          { seriesName: { contains: "100\\%\\_", mode: "insensitive" } },
          { lengthCm: { contains: "100\\%\\_", mode: "insensitive" } },
        ],
      },
      take: 51,
    }),
  );
  await expect(
    service.publicCatalog("salon-a", undefined, " "),
  ).rejects.toMatchObject({ status: 400 });
  const fields = findMany.mock.calls[0]![0].select;
  expect(fields.publicThumbnail).toBe(true);
  expect(fields.colorCode).toBe(true);
  for (const key of [
    "modelName",
    "seriesName",
    "lengthCm",
    "packageNetQuantity",
  ])
    expect(fields[key]).toBe(true);
  for (const key of ["b2bThumbnail", "unitCost", "costCurrency"])
    expect(fields).not.toHaveProperty(key);
  expect(findMany).toHaveBeenCalledTimes(1);
});
describe("inventory rollout and permissions", () => {
  it("never accesses new tables when rollout is closed", async () => {
    vi.stubEnv("MVP_INVENTORY_ENABLED", "false");
    const permissions = { assertBusinessAccess: vi.fn() };
    const service = new InventoryService({} as never, permissions as never);
    await expect(service.list(user, "business")).rejects.toThrow(
      "INVENTORY_DISABLED",
    );
    await expect(service.publicCatalog("business")).rejects.toThrow(
      "INVENTORY_DISABLED",
    );
    await expect(
      service.consumption(user, "business", "appointment"),
    ).rejects.toThrow("INVENTORY_DISABLED");
    await expect(
      service.consume(user, "business", "appointment", {
        reason: "Test",
        items: [],
      }),
    ).rejects.toThrow("INVENTORY_DISABLED");
    expect(permissions.assertBusinessAccess).not.toHaveBeenCalled();
  });
  it("checks low stock against each active product threshold within the authorized business", async () => {
    vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
    const threshold = Symbol("catalog threshold");
    const findMany = vi.fn().mockResolvedValue(
      Array.from({ length: 21 }, (_, index) => ({
        name: `Ürün ${index}`,
        unit: "ML",
        stockQuantity: new Prisma.Decimal("0.125"),
        lowStockThreshold: new Prisma.Decimal("1"),
        price: "123.45",
      })),
    );
    const assertBusinessAccess = vi.fn();
    const service = new InventoryService(
      {
        catalogProduct: { fields: { lowStockThreshold: threshold }, findMany },
      } as never,
      { assertBusinessAccess } as never,
    );
    const result = await service.lowStockOverview(user, "salon-a");
    expect(assertBusinessAccess).toHaveBeenCalledExactlyOnceWith(
      user,
      "salon-a",
      "inventory:read",
    );
    expect(findMany).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: {
          businessId: "salon-a",
          isActive: true,
          stockQuantity: { lte: threshold },
        },
        take: 21,
      }),
    );
    expect(result.hasMore).toBe(true);
    expect(result.products).toHaveLength(20);
    expect(result.products[0]).toEqual({
      name: "Ürün 0",
      unit: "ML",
      quantity: 0.125,
      minimumShortfall: "0.875",
    });
    vi.stubEnv("MVP_INVENTORY_ENABLED", "false");
    await expect(service.lowStockOverview(user, "salon-a")).rejects.toThrow(
      "INVENTORY_DISABLED",
    );
    expect(findMany).toHaveBeenCalledTimes(1);
  });
  it("gives inventory access to management roles and denies staff/customer", () => {
    const permissions = new PermissionsService({} as never);
    for (const role of [
      "SUPER_ADMIN",
      "BUSINESS_OWNER",
      "BUSINESS_ADMIN",
      "MANAGER",
    ] as const) {
      expect(permissions.has(role, "inventory:read")).toBe(true);
      expect(permissions.has(role, "inventory:manage")).toBe(true);
    }
    expect(permissions.has("STAFF", "inventory:read")).toBe(false);
    expect(permissions.has("CUSTOMER", "inventory:manage")).toBe(false);
  });
});

it("paginates stock movements and scopes the cursor to the selected product", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const createdAt = new Date("2026-12-03T12:00:00Z");
  const rows = Array.from({ length: 51 }, (_, i) => ({
    id: `movement-${51 - i}`,
    createdAt,
    direction: "IN",
    quantity: new Prisma.Decimal("1"),
    quantityAfter: new Prisma.Decimal("3"),
    operation: { type: "MOVEMENT", response: null, actorId: "owner" },
  }));
  const findFirst = vi
    .fn()
    .mockResolvedValueOnce(rows[49])
    .mockResolvedValueOnce(null);
  const findMany = vi
    .fn()
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(rows.slice(50));
  const db = {
    catalogProduct: {
      findFirst: vi.fn().mockResolvedValue({ id: "product-a" }),
    },
    inventoryMovement: { findFirst, findMany },
  };
  const service = new InventoryService(
    db as never,
    { assertBusinessAccess: vi.fn() } as never,
  );
  const first = await service.historyPage(user, "salon-a", "product-a");
  expect(first.items).toHaveLength(50);
  expect(first.nextCursor).toBe("movement-2");
  const next = await service.historyPage(
    user,
    "salon-a",
    "product-a",
    first.nextCursor!,
  );
  expect(next).toEqual({
    items: [
      {
        id: "movement-1",
        createdAt,
        direction: "IN",
        quantity: new Prisma.Decimal("1"),
        quantityAfter: new Prisma.Decimal("3"),
        quantityBefore: "2",
        actorId: "owner",
      },
    ],
    nextCursor: null,
  });
  expect(findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: {
        businessId: "salon-a",
        productId: "product-a",
        OR: [
          { createdAt: { lt: createdAt } },
          { createdAt, id: { lt: "movement-2" } },
        ],
      },
      take: 51,
    }),
  );
  await expect(
    service.historyPage(user, "salon-a", "product-a", "foreign"),
  ).rejects.toThrow("Movement cursor not found");
  expect(findFirst).toHaveBeenLastCalledWith({
    where: { id: "foreign", businessId: "salon-a", productId: "product-a" },
    select: { id: true, createdAt: true },
  });
  expect(findMany).toHaveBeenCalledTimes(2);
});

it("guarded manual movement replays its receipt and rejects a stale new operation", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  let revision = 2,
    stock = new Prisma.Decimal("1.125");
  const receipts = new Map<
    string,
    { requestHash: string; response: unknown }
  >();
  const createMovement = vi.fn(async () => ({ id: "m" }));
  const tx = {
    catalogProduct: {
      findFirst: vi.fn(async () => ({
        id: "p",
        unit: "ML",
        revision,
        stockQuantity: stock,
      })),
      updateMany: vi.fn(
        async ({ data }: { data: { stockQuantity: Prisma.Decimal } }) => {
          stock = data.stockQuantity;
          revision++;
          return { count: 1 };
        },
      ),
    },
    inventoryMovement: { create: createMovement },
    inventoryOperation: {
      findUnique: vi.fn(
        async ({
          where,
        }: {
          where: { businessId_keyHash: { keyHash: string } };
        }) => receipts.get(where.businessId_keyHash.keyHash),
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: { keyHash: string; requestHash: string };
        }) => {
          receipts.set(data.keyHash, {
            requestHash: data.requestHash,
            response: {},
          });
          return { id: data.keyHash };
        },
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { response: unknown };
        }) => {
          receipts.get(where.id)!.response = data.response;
        },
      ),
    },
  };
  const db = {
    $transaction: async <T>(fn: (value: typeof tx) => Promise<T>) => {
      const old = new Map(receipts);
      try {
        return await fn(tx);
      } catch (e) {
        receipts.clear();
        for (const [k, v] of old) receipts.set(k, v);
        throw e;
      }
    },
  };
  const service = new InventoryService(
    db as never,
    { assertBusinessAccess: vi.fn() } as never,
  );
  const command = {
    expectedRevision: 2,
    idempotencyKey: "web-stock:p:2",
    direction: "OUT" as const,
    quantity: "0.125",
    reason: "Use",
  };
  const first = await service.move(user, "a", "p", command);
  expect(first).toMatchObject({
    businessId: "a",
    productId: "p",
    quantityAfter: "1",
    expectedRevision: 2,
  });
  await expect(service.move(user, "a", "p", command)).resolves.toEqual(first);
  await expect(
    service.move(user, "a", "p", { ...command, idempotencyKey: "other-key" }),
  ).rejects.toThrow("revision changed");
  await expect(
    service.move(user, "a", "p", { ...command, quantity: "0.25" }),
  ).rejects.toThrow("different input");
  expect(createMovement).toHaveBeenCalledTimes(1);
});

it("permits ticket-only material reads just for a currently granted completed unissued visit", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const findGrant = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValue({ businessId: "business" });
  const findAppointment = vi
    .fn()
    .mockResolvedValueOnce(null)
    .mockResolvedValue({ id: "visit", status: "COMPLETED" });
  const findMany = vi.fn().mockResolvedValue([]);
  const tx = {
    ticketOperator: { findFirst: findGrant },
    appointment: { findFirst: findAppointment },
    catalogProduct: { findMany },
  };
  const access = { assertBusinessAccess: vi.fn() };
  const service = new InventoryService(
    {
      $transaction: (action: (db: typeof tx) => unknown) => action(tx),
    } as never,
    access as never,
  );
  const read = () =>
    service.materialProducts(
      user,
      "business",
      "visit",
      undefined,
      "50%_",
      true,
    );
  await expect(read()).rejects.toMatchObject({ status: 403 });
  expect(findAppointment).not.toHaveBeenCalled();
  await expect(read()).rejects.toMatchObject({ status: 404 });
  expect(findMany).not.toHaveBeenCalled();
  await expect(read()).resolves.toEqual({ items: [], nextCursor: null });
  expect(findAppointment).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: {
        id: "visit",
        businessId: "business",
        status: "COMPLETED",
        ticket: null,
      },
    }),
  );
  expect(findMany).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      where: expect.objectContaining({
        businessId: "business",
        isActive: true,
        OR: expect.arrayContaining([
          { modelName: { contains: "50\\%\\_", mode: "insensitive" } },
          { seriesName: { contains: "50\\%\\_", mode: "insensitive" } },
          { lengthCm: { contains: "50\\%\\_", mode: "insensitive" } },
        ]),
      }),
      select: {
        id: true,
        businessId: true,
        name: true,
        sku: true,
        brand: true,
        colorCode: true,
        modelName: true,
        seriesName: true,
        lengthCm: true,
        packageNetQuantity: true,
        unit: true,
        isActive: true,
        stockQuantity: true,
      },
      take: 51,
    }),
  );
  expect(access.assertBusinessAccess).not.toHaveBeenCalled();
});

it("restricts exact material barcode lookup to the granted appointment and a checksum-valid SKU", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const findMany = vi.fn().mockResolvedValue([]);
  const tx = {
    ticketOperator: {
      findFirst: vi.fn().mockResolvedValue({ businessId: "business" }),
    },
    appointment: {
      findFirst: vi
        .fn()
        .mockResolvedValue({ id: "visit", status: "COMPLETED" }),
    },
    catalogProduct: { findMany },
  };
  const service = new InventoryService(
    {
      $transaction: (action: (db: typeof tx) => unknown) => action(tx),
    } as never,
    { assertBusinessAccess: vi.fn() } as never,
  );
  const code = "0123456789012";
  for (const invalid of [
    [undefined, undefined, "0123456789013"],
    ["p", undefined, code],
    [undefined, "GOLD", code],
  ]) {
    await expect(
      service.materialProducts(
        user,
        "business",
        "visit",
        invalid[0],
        invalid[1],
        true,
        invalid[2],
      ),
    ).rejects.toMatchObject({ status: 400 });
  }
  expect(findMany).not.toHaveBeenCalled();
  await expect(
    service.materialProducts(
      user,
      "business",
      "visit",
      undefined,
      undefined,
      true,
      code,
    ),
  ).resolves.toEqual({ items: [], nextCursor: null });
  const query = findMany.mock.calls[0]![0];
  expect(query.where).toEqual({
    businessId: "business",
    isActive: true,
    sku: code,
  });
  expect(query.select).not.toHaveProperty("unitCost");
  expect(query.select).not.toHaveProperty("price");
});
it("checks only the selected public products without disclosing remaining quantities", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const findMany = vi.fn().mockResolvedValue([
    {
      id: "a",
      sku: "A",
      name: "Example",
      unit: "UNIT",
      stockQuantity: new Prisma.Decimal(0),
    },
  ]);
  const service = new InventoryService(
    {
      business: { findFirst: vi.fn().mockResolvedValue({ id: "shop" }) },
      catalogProduct: { findMany },
    } as never,
    {} as never,
  );
  const selection = (ids: string[]) =>
    service.publicCatalog("shop", undefined, undefined, ids);
  await expect(selection(["a", "b"])).resolves.toEqual({
    items: [
      {
        id: "a",
        sku: "A",
        name: "Example",
        unit: "UNIT",
        availability: "OUT_OF_STOCK",
        variantKey: expect.stringMatching(/^[a-f0-9]{64}$/),
        variantLabel: "A",
      },
    ],
    nextCursor: null,
  });
  expect(findMany.mock.calls[0]?.[0].where).toEqual({
    businessId: "shop",
    isActive: true,
    isPublic: true,
    id: { in: ["a", "b"] },
  });
  for (const invalid of [
    [],
    ["a", "a"],
    ["%"],
    Array.from({ length: 21 }, (_, i) => String(i)),
  ])
    await expect(selection(invalid)).rejects.toThrow(
      "Invalid product selection",
    );
  expect(findMany).toHaveBeenCalledTimes(1);
});

it("looks up exact catalog SKU using the authorized tenant index without exposing unit costs", async () => {
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  const sku = "0123456789012";
  const row = {
    id: "product",
    businessId: "salon-a",
    sku,
    name: "Bakım",
    unit: "UNIT",
    isActive: false,
  };
  const findUnique = vi
    .fn()
    .mockResolvedValueOnce(row)
    .mockResolvedValueOnce(null);
  const assertBusinessAccess = vi.fn();
  const service = new InventoryService(
    { catalogProduct: { findUnique } } as never,
    { assertBusinessAccess } as never,
  );
  await expect(
    service.lookupBySku(user, "salon-a", sku),
  ).resolves.toMatchObject({
    businessId: "salon-a",
    sku,
    product: row,
  });
  expect(findUnique).toHaveBeenCalledExactlyOnceWith({
    where: { businessId_sku: { businessId: "salon-a", sku } },
    omit: { unitCost: true, costCurrency: true },
  });
  expect(assertBusinessAccess).toHaveBeenCalledExactlyOnceWith(
    user,
    "salon-a",
    "inventory:read",
  );
  await expect(
    service.lookupBySku(user, "salon-a", "missing"),
  ).resolves.toEqual({
    businessId: "salon-a",
    sku: "missing",
    product: null,
  });
  await expect(
    service.lookupBySku(user, "salon-a", "../x"),
  ).rejects.toMatchObject({ status: 400 });
  assertBusinessAccess.mockRejectedValueOnce(new Error("forbidden"));
  await expect(service.lookupBySku(user, "foreign", sku)).rejects.toThrow(
    "forbidden",
  );
  expect(findUnique).toHaveBeenCalledTimes(2);
});
