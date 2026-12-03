import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InventoryService } from "./inventory.service.js";
import { PermissionsService } from "../auth/permissions.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
afterEach(() => vi.unstubAllEnvs());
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
    operation: { type: "MOVEMENT", response: null },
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
    items: [{ id: "movement-1", createdAt }],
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
