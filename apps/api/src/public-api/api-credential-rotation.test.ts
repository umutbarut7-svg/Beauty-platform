import { describe, expect, it, vi } from "vitest";
import { ApiCredentialService } from "./api-credential.service.js";
import type { PrismaService } from "../database/prisma.service.js";

function fixture() {
  const tx = {
    $queryRawUnsafe: vi.fn().mockResolvedValue([]),
    aPIClient: { findFirst: vi.fn().mockResolvedValue({ id: "client" }) },
    aPICredential: {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      create: vi
        .fn()
        .mockResolvedValue({ id: "new", fingerprint: "fp", expiresAt: null }),
    },
  };
  const transaction = vi.fn(
    async (callback: (value: typeof tx) => Promise<unknown>) => callback(tx),
  );
  const service = new ApiCredentialService({
    $transaction: transaction,
  } as unknown as PrismaService);
  return { tx, transaction, service };
}
describe("credential rotation", () => {
  it("uses a single transaction and tenant scoped active lookup", async () => {
    const { tx, transaction, service } = fixture();
    const result = await service.rotate("tenant", "client");
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.aPIClient.findFirst).toHaveBeenNthCalledWith(1, {
      where: {
        id: "client",
        status: "ACTIVE",
        application: {
          businessId: "tenant",
          status: "ACTIVE",
          business: { status: "ACTIVE" },
        },
      },
      select: { id: true },
    });
    expect(tx.aPICredential.updateMany).toHaveBeenCalledTimes(1);
    expect(result.apiKey).toMatch(/^pk_/);
    expect(tx.aPICredential.create.mock.calls[0]?.[0].data.secretHash).not.toBe(
      result.apiKey,
    );
  });
  it("denies foreign or inactive client without mutation", async () => {
    const { tx, service } = fixture();
    tx.aPIClient.findFirst.mockResolvedValueOnce(null);
    await expect(service.rotate("tenant", "client")).rejects.toMatchObject({
      status: 403,
    });
    expect(tx.aPICredential.updateMany).not.toHaveBeenCalled();
    expect(tx.aPICredential.create).not.toHaveBeenCalled();
  });
  it("rejects invalid expiration", async () => {
    const { tx, service } = fixture();
    await expect(service.issue("client", new Date(NaN))).rejects.toMatchObject({
      status: 400,
    });
    expect(tx.aPICredential.create).not.toHaveBeenCalled();
  });
  it("propagates create failure to transaction boundary", async () => {
    const { tx, service } = fixture();
    tx.aPICredential.create.mockRejectedValueOnce(new Error("write failed"));
    await expect(service.rotate("tenant", "client")).rejects.toThrow(
      "write failed",
    );
  });
});
