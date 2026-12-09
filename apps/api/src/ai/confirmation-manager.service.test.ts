/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { ConfirmationManager } from "./confirmation-manager.service.js";
function database(expiresAt = new Date(Date.now() + 60_000)) {
  const row: Record<string, unknown> = {
    id: "action",
    businessId: "tenant-a",
    sessionId: "session",
    status: "PENDING",
    expiresAt,
    toolName: "booking.create",
    arguments: { serviceId: "s" },
  };
  return {
    row,
    agentPendingAction: {
      findFirst: async ({ where }: any) =>
        where.businessId === row.businessId &&
        where.sessionId === row.sessionId &&
        where.id === row.id
          ? row
          : null,
      updateMany: async ({ where, data }: any) => {
        if (
          where.status !== row.status ||
          where.id !== row.id ||
          (where.businessId !== undefined &&
            where.businessId !== row.businessId) ||
          (where.sessionId !== undefined &&
            where.sessionId !== row.sessionId) ||
          (where.expiresAt?.gt && expiresAt <= where.expiresAt.gt)
        )
          return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      findUnique: async () => row,
      create: async ({ data }: any) => ({ ...data, id: "action" }),
      update: async ({ data }: any) => Object.assign(row, data),
    },
  };
}
describe("confirmation manager", () => {
  it("atomically prevents confirmation replay", async () => {
    const db = database();
    const manager = new ConfirmationManager(db as never);
    await expect(
      manager.claim("tenant-a", "session", "action"),
    ).resolves.toMatchObject({ status: "CONFIRMED" });
    await expect(
      manager.claim("tenant-a", "session", "action"),
    ).rejects.toThrow("already consumed");
  });
  it("rejects cross-tenant action lookup", async () => {
    const manager = new ConfirmationManager(database() as never);
    await expect(
      manager.claim("tenant-b", "session", "action"),
    ).rejects.toThrow("not found");
  });
  it("expires stale actions without execution", async () => {
    const manager = new ConfirmationManager(database(new Date(0)) as never);
    await expect(
      manager.claim("tenant-a", "session", "action"),
    ).rejects.toThrow("expired");
  });
  it("supports explicit rejection once", async () => {
    const manager = new ConfirmationManager(database() as never);
    await expect(
      manager.reject("tenant-a", "session", "action"),
    ).resolves.toBeUndefined();
    await expect(
      manager.reject("tenant-a", "session", "action"),
    ).rejects.toThrow();
  });
});

describe("confirmation concurrency boundaries", () => {
  it("allows exactly one simultaneous claim", async () => {
    const db = database();
    const manager = new ConfirmationManager(db as never);
    const results = await Promise.allSettled([
      manager.claim("tenant-a", "session", "action"),
      manager.claim("tenant-a", "session", "action"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(1);
    expect(db.row.status).toBe("CONFIRMED");
  });
  it("allows only one of concurrent claim and rejection", async () => {
    const db = database();
    const manager = new ConfirmationManager(db as never);
    const results = await Promise.allSettled([
      manager.claim("tenant-a", "session", "action"),
      manager.reject("tenant-a", "session", "action"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(["CONFIRMED", "REJECTED"]).toContain(db.row.status);
  });
  it("rejects a different session without consuming the action", async () => {
    const db = database();
    const manager = new ConfirmationManager(db as never);
    await expect(manager.claim("tenant-a", "other", "action")).rejects.toThrow(
      "not found",
    );
    await expect(
      manager.reject("tenant-a", "other", "action"),
    ).rejects.toThrow();
    expect(db.row.status).toBe("PENDING");
  });
});
