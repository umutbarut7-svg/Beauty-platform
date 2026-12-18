import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { B2BService } from "./b2b.service.js";
import { PermissionsService } from "../auth/permissions.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
afterEach(() => vi.unstubAllEnvs());
describe("B2B common gate and role boundary", () => {
  it("requires both inventory and B2B rollout without querying absent models", async () => {
    const auth = { assertBusinessAccess: vi.fn() };
    const service = new B2BService({} as never, auth as never, {} as never);
    for (const flags of [
      ["false", "true"],
      ["true", "false"],
      ["false", "false"],
    ]) {
      vi.stubEnv("MVP_B2B_ENABLED", flags[0]!);
      vi.stubEnv("MVP_INVENTORY_ENABLED", flags[1]!);
      await expect(service.profile(user, "business")).rejects.toThrow(
        "B2B_DISABLED",
      );
    }
    expect(auth.assertBusinessAccess).not.toHaveBeenCalled();
  });
  it("grants management access without granting staff/customer access", () => {
    const permissions = new PermissionsService({} as never);
    for (const role of [
      "BUSINESS_OWNER",
      "BUSINESS_ADMIN",
      "MANAGER",
      "SUPER_ADMIN",
    ] as const)
      expect(permissions.has(role, "b2b:manage")).toBe(true);
    expect(permissions.has("STAFF", "b2b:read")).toBe(false);
    expect(permissions.has("CUSTOMER", "b2b:manage")).toBe(false);
  });
});
describe("B2B quote audit", () => {
  function quoteFixture() {
    vi.stubEnv("MVP_B2B_ENABLED", "true");
    vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
    const quotes = {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: "quote" }),
      findFirst: vi.fn().mockResolvedValue({ id: "quote" }),
      findFirstOrThrow: vi.fn().mockResolvedValue({
        id: "quote",
        supplierBusinessId: "supplier",
        status: "DECLINED",
        revision: 1,
      }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    };
    const audit = vi.fn();
    const tx = {
      b2BQuoteRequest: quotes,
      auditLog: { create: audit },
      catalogProduct: {
        findFirst: vi.fn().mockResolvedValue({
          id: "product",
          name: "Product",
          sku: "sku",
          unit: "UNIT",
        }),
      },
    };
    const db = {
      $transaction: (work: (client: typeof tx) => unknown) => work(tx),
    };
    const svc = new B2BService(
      db as never,
      {
        assertBusinessAccess: vi.fn(),
      } as never,
      {} as never,
    );
    return { svc, quotes, audit };
  }

  it("returns displayable quote receipts while creation retries audit only once", async () => {
    const { svc, quotes, audit } = quoteFixture();
    const dto = {
      supplierBusinessId: "supplier",
      productId: "product",
      quantity: "2",
      note: "private commercial terms",
      idempotencyKey: "quote-key",
    };
    const receipt = {
      id: "quote",
      buyerBusinessId: "buyer",
      supplierBusinessId: "supplier",
      productId: "product",
      productName: "Product",
      status: "REQUESTED",
      revision: 0,
    };
    quotes.create.mockResolvedValueOnce(receipt);
    await expect(svc.requestQuote(user, "buyer", dto)).resolves.toEqual(
      receipt,
    );
    expect(quotes.create.mock.calls[0]?.[0].select).toMatchObject({
      id: true,
      buyerBusinessId: true,
      revision: true,
    });
    const requestHash = quotes.create.mock.calls[0]?.[0].data.requestHash;
    quotes.findUnique.mockResolvedValue({ ...receipt, requestHash });
    await expect(svc.requestQuote(user, "buyer", dto)).resolves.toEqual(
      receipt,
    );
    expect(quotes.create).toHaveBeenCalledTimes(1);
    expect(audit).toHaveBeenCalledExactlyOnceWith({
      data: {
        businessId: "buyer",
        actorId: user.id,
        actorType: "USER",
        action: "B2B_QUOTE_REQUESTED",
        resourceType: "B2BQuoteRequest",
        resourceId: "quote",
        result: "SUCCEEDED",
      },
    });
  });

  it("rejects a stale selected variant without creating or auditing a quote", async () => {
    const { svc, quotes, audit } = quoteFixture();
    await expect(
      svc.requestQuote(user, "buyer", {
        supplierBusinessId: "supplier",
        productId: "product",
        quantity: "2",
        note: "",
        idempotencyKey: "quote-key",
        expectedVariant: "stale",
      }),
    ).rejects.toThrow("Supplier product variant changed");
    expect(quotes.create).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("returns only scoped committed decision receipts and rejects outdated cancellation", async () => {
    const { svc, quotes, audit } = quoteFixture();
    await expect(
      svc.reply(user, "supplier", "quote", {
        action: "DECLINE",
        note: "private response",
        expectedRevision: 0,
      }),
    ).resolves.toMatchObject({ id: "quote", status: "DECLINED", revision: 1 });
    expect(quotes.findFirstOrThrow).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        where: { id: "quote", supplierBusinessId: "supplier" },
      }),
    );
    expect(quotes.updateMany.mock.calls[0]?.[0].where).toMatchObject({
      supplierBusinessId: "supplier",
      status: "REQUESTED",
      revision: 0,
    });
    expect(audit.mock.calls[0]?.[0].data).toMatchObject({
      businessId: "supplier",
      action: "B2B_QUOTE_DECLINED",
    });
    quotes.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(svc.cancel(user, "buyer", "quote", 0)).rejects.toThrow(
      "Quote changed",
    );
    expect(quotes.updateMany.mock.calls[1]?.[0].where).toMatchObject({
      buyerBusinessId: "buyer",
      revision: 0,
    });
    expect(audit).toHaveBeenCalledTimes(1);
    quotes.findFirst.mockResolvedValueOnce(null);
    await expect(svc.cancel(user, "other", "quote", 0)).rejects.toThrow(
      "Quote not found",
    );
    expect(audit).toHaveBeenCalledTimes(1);
  });
});
