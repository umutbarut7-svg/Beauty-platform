import { describe, expect, it, vi } from "vitest";
import { AICostReceiptService } from "./ai-cost-receipt.service.js";

const input = {
  eventId: "event-1",
  configurationId: "rate-1",
  inputTokens: 1n,
  outputTokens: 1n,
  toolExecutions: 0n,
  occurredAt: new Date("2026-12-01T00:00:00Z"),
};

function fixture() {
  const rate = {
    id: "rate-1",
    currency: "TRY",
    inputPerMillionMinor: 30n,
    outputPerMillionMinor: 70n,
    toolExecutionMinor: 2n,
  };
  const tx = {
    $queryRawUnsafe: vi.fn(),
    aICostReceipt: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi
        .fn()
        .mockImplementation(({ data }) => ({ id: "receipt", ...data })),
    },
    tenantGlobalizationProfile: {
      findUnique: vi.fn().mockResolvedValue({ marketId: "market-a" }),
    },
    aICostConfiguration: { findFirst: vi.fn().mockResolvedValue(rate) },
  };
  const db = {
    $transaction: vi.fn(async (fn: (value: typeof tx) => unknown) => fn(tx)),
  };
  return { tx, rate, db, service: new AICostReceiptService(db as never) };
}

describe("AICostReceiptService", () => {
  it("preserves costs smaller than one currency minor unit", async () => {
    const { service, tx } = fixture();
    expect(await service.record("a", input)).toMatchObject({
      costMicroMinor: 100n,
      currency: "TRY",
      configurationId: "rate-1",
    });
    expect(tx.aICostConfiguration.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          marketId: "market-a",
          status: "ACTIVE",
          id: "rate-1",
        }),
      }),
    );
  });
  it("preserves full tool cost plus fractional token cost", async () => {
    const { service } = fixture();
    expect(
      await service.record("a", { ...input, toolExecutions: 2n }),
    ).toMatchObject({ costMicroMinor: 4_000_100n });
  });
  it("returns original receipt without a second write or price lookup", async () => {
    const { service, tx } = fixture();
    const first = await service.record("a", input);
    tx.aICostReceipt.findUnique.mockResolvedValueOnce(first);
    expect(await service.record("a", input)).toEqual(first);
    expect(tx.aICostReceipt.create).toHaveBeenCalledTimes(1);
    expect(tx.aICostConfiguration.findFirst).toHaveBeenCalledTimes(1);
  });
  it("rejects conflicting replay", async () => {
    const { service, tx } = fixture();
    const first = await service.record("a", input);
    tx.aICostReceipt.findUnique.mockResolvedValueOnce(first);
    await expect(
      service.record("a", { ...input, inputTokens: 2n }),
    ).rejects.toThrow("replay mismatch");
    expect(tx.aICostReceipt.create).toHaveBeenCalledTimes(1);
  });
  it("rejects unavailable tenant-scoped pricing before writing", async () => {
    const { service, tx } = fixture();
    tx.aICostConfiguration.findFirst.mockResolvedValueOnce(null);
    await expect(service.record("b", input)).rejects.toThrow(
      "configuration unavailable",
    );
    expect(tx.aICostReceipt.findUnique).toHaveBeenCalledWith({
      where: {
        businessId_eventId: { businessId: "b", eventId: input.eventId },
      },
    });
    expect(tx.aICostReceipt.create).not.toHaveBeenCalled();
  });
  it("rejects negative usage and integer storage overflow", async () => {
    const { service, tx, db } = fixture();
    await expect(
      service.record("a", { ...input, outputTokens: -1n }),
    ).rejects.toThrow("Invalid AI cost usage");
    expect(db.$transaction).not.toHaveBeenCalled();
    await expect(
      service.record("a", {
        ...input,
        inputTokens: 9_223_372_036_854_775_807n,
      }),
    ).rejects.toThrow("storage range");
    expect(tx.aICostReceipt.create).not.toHaveBeenCalled();
  });
});
