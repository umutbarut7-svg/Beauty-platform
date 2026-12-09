/* eslint-disable @typescript-eslint/no-explicit-any */
import "reflect-metadata";
import { afterEach, describe, it, expect, vi } from "vitest";
import { InventoryService } from "./inventory.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const key = "web-import:12345678-1234-4123-8123-123456789abc";
const product = {
  sku: "sku",
  name: "Product",
  price: "1.20",
  currency: "TRY",
  unit: "UNIT" as const,
  lowStockThreshold: "2",
};
afterEach(() => vi.unstubAllEnvs());
describe("confirmed inventory import", () => {
  it("replays one scoped receipt and rejects conflicting payload without duplicate creation", async () => {
    vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
    const receipts = new Map<string, any>(),
      create = vi.fn(async () => ({ id: "p" })),
      count = vi.fn(async () => 0);
    const tx = {
      catalogProduct: { count, create },
      inventoryOperation: {
        findUnique: vi.fn(async ({ where }: any) =>
          receipts.get(where.businessId_keyHash.keyHash),
        ),
        create: vi.fn(async ({ data }: any) => {
          receipts.set(data.keyHash, {
            requestHash: data.requestHash,
            response: {},
          });
          return { id: data.keyHash };
        }),
        update: vi.fn(async ({ where, data }: any) => {
          receipts.get(where.id).response = data.response;
        }),
      },
    };
    const access = vi.fn(),
      service = new InventoryService(
        { $transaction: async (fn: any) => fn(tx) } as never,
        { assertBusinessAccess: access } as never,
      );
    const dto = { idempotencyKey: key, products: [product] };
    const receipt = await service.importProducts(user, "a", dto, true);
    expect(receipt).toEqual({
      businessId: "a",
      idempotencyKey: key,
      items: [{ id: "p", sku: "SKU" }],
    });
    await expect(service.importProducts(user, "a", dto, true)).resolves.toEqual(
      receipt,
    );
    await expect(
      service.importProducts(
        user,
        "a",
        { ...dto, products: [{ ...product, name: "Other" }] },
        true,
      ),
    ).rejects.toThrow("different input");
    await expect(
      service.importProducts(
        user,
        "a",
        { ...dto, products: [{ ...product, isPublic: true }] },
        true,
      ),
    ).rejects.toThrow("Invalid confirmed import");
    expect(create).toHaveBeenCalledTimes(1);
    expect(access).toHaveBeenCalledWith(user, "a", "inventory:manage", tx);
  });
  it("rejects existing SKU before creating any product", async () => {
    vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
    const create = vi.fn();
    const tx = {
      catalogProduct: { count: vi.fn(async () => 1), create },
      inventoryOperation: {
        findUnique: vi.fn(async () => null),
        create: vi.fn(async () => ({ id: "op" })),
      },
    };
    const service = new InventoryService(
      { $transaction: async (fn: any) => fn(tx) } as never,
      { assertBusinessAccess: vi.fn() } as never,
    );
    await expect(
      service.importProducts(
        user,
        "a",
        { idempotencyKey: key, products: [product] },
        true,
      ),
    ).rejects.toThrow("SKU already exists");
    expect(create).not.toHaveBeenCalled();
  });
});
