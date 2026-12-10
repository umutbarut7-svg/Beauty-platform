import { describe, expect, it, vi } from "vitest";
import { AIProviderBudgetService } from "./ai-provider-budget.service.js";
const request = {
  eventId: "request-1",
  actorId: "actor",
  provider: "OPENAI",
  model: "fixture",
  configurationId: "rate",
  maxInputTokens: 10n,
  maxOutputTokens: 5n,
};
function fixture() {
  const budget = {
    provider: "OPENAI",
    currency: "USD",
    limitMicroMinor: 100n,
    enabled: true,
  };
  const row = {
    id: "call",
    provider: "OPENAI",
    state: "DISPATCHED",
    estimatedMicroMinor: 30n,
    inputPerMillionMinor: 2n,
    outputPerMillionMinor: 2n,
    inputTokens: null as bigint | null,
    outputTokens: null as bigint | null,
    businessId: null as string | null,
    configurationId: "rate",
    currency: "USD",
    createdAt: new Date("2026-12-09T10:00:00Z"),
  };
  const db = {
    $queryRawUnsafe: vi.fn(async () => []),
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(db)),
    aIProviderBudget: {
      findUnique: vi.fn(async () => budget),
      update: vi.fn(),
    },
    aIProviderCall: {
      findUnique: vi.fn(async (): Promise<unknown> => null),
      findFirst: vi.fn(async (arg: { where: { id?: string } }) =>
        arg.where.id ? row : null,
      ),
      aggregate: vi.fn(async () => ({
        _sum: { actualMicroMinor: 0n, estimatedMicroMinor: 0n },
      })),
      create: vi.fn(async () => ({ id: "call", provider: "OPENAI" })),
      update: vi.fn(),
      updateMany: vi.fn(async () => ({ count: 1 })),
    },
    aICostReceipt: { findUnique: vi.fn(async () => null), create: vi.fn() },
    tenantGlobalizationProfile: { findUnique: vi.fn(async () => null) },
    aICostConfiguration: {
      findFirst: vi.fn(async () => ({
        id: "rate",
        inputPerMillionMinor: 2n,
        outputPerMillionMinor: 2n,
      })),
    },
  };
  return { db, budget, row, service: new AIProviderBudgetService(db as never) };
}
describe("durable provider spend admission (unit doubles)", () => {
  it("denies unconfigured budget and reserves exact fractional cost without inventing a tenant", async () => {
    const { service, db, budget } = fixture();
    budget.enabled = false;
    await expect(service.reserve(request)).rejects.toThrow(
      "AI_COST_ADMISSION_REQUIRED",
    );
    budget.enabled = true;
    await expect(service.reserve(request)).resolves.toEqual({
      id: "call",
      provider: "OPENAI",
    });
    expect(db.aIProviderCall.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          estimatedMicroMinor: 30n,
          businessId: undefined,
          currency: "USD",
        }),
      }),
    );
    expect(db.$queryRawUnsafe).toHaveBeenCalled();
  });
  it("denies reservations above remaining budget and duplicate event", async () => {
    const { service, db, budget } = fixture();
    budget.limitMicroMinor = 29n;
    await expect(service.reserve(request)).rejects.toThrow(
      "AI_COST_ADMISSION_REQUIRED",
    );
    db.aIProviderCall.findUnique.mockResolvedValueOnce({ id: "existing" });
    await expect(service.reserve(request)).rejects.toThrow(
      "AI_PROVIDER_EVENT_ALREADY_RESERVED",
    );
    expect(db.aIProviderCall.create).not.toHaveBeenCalled();
  });
  it("does not cancel a dispatched call; uncertainty disables spending", async () => {
    const { service, db } = fixture();
    db.aIProviderCall.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.cancelBeforeDispatch("OPENAI", "call"),
    ).rejects.toThrow("STATE_CHANGED");
    await service.markUnknown("OPENAI", "call");
    expect(db.aIProviderCall.updateMany).toHaveBeenLastCalledWith({
      where: { id: "call", provider: "OPENAI", state: "DISPATCHED" },
      data: { state: "UNKNOWN" },
    });
    expect(db.aIProviderBudget.update).toHaveBeenCalledWith({
      where: { provider: "OPENAI" },
      data: { enabled: false },
    });
  });
  it("records actual usage and disables admission if reserve was exceeded", async () => {
    const { service, db } = fixture();
    await service.settle("OPENAI", "call", 20n, 5n);
    expect(db.aIProviderCall.update).toHaveBeenCalledWith({
      where: { id: "call" },
      data: {
        state: "SETTLED",
        inputTokens: 20n,
        outputTokens: 5n,
        actualMicroMinor: 50n,
      },
    });
    expect(db.aIProviderBudget.update).toHaveBeenCalledTimes(1);
  });
  it("projects tenant usage into one reporting receipt using reservation prices", async () => {
    const { service, db, row } = fixture();
    row.businessId = "tenant";
    await service.settle("OPENAI", "call", 3n, 2n);
    expect(db.aICostReceipt.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        businessId: "tenant",
        eventId: "provider-call",
        configurationId: "rate",
        currency: "USD",
        costMicroMinor: 10n,
        toolExecutions: 0n,
        occurredAt: row.createdAt,
      }),
    });
    expect(db.aICostReceipt.create).toHaveBeenCalledTimes(1);
    row.state = "SETTLED";
    row.inputTokens = 3n;
    row.outputTokens = 2n;
    await service.settle("OPENAI", "call", 3n, 2n);
    expect(db.aICostReceipt.create).toHaveBeenCalledTimes(1);
  });
  it("rechecks held cost against current budget before dispatch", async () => {
    const { service, db, row, budget } = fixture();
    row.state = "RESERVED";
    db.aIProviderCall.aggregate.mockResolvedValue({
      _sum: { actualMicroMinor: 0n, estimatedMicroMinor: 30n },
    });
    budget.limitMicroMinor = 29n;
    await expect(service.dispatch("OPENAI", "call")).rejects.toThrow(
      "AI_COST_ADMISSION_REQUIRED",
    );
    expect(db.aIProviderCall.updateMany).not.toHaveBeenCalled();
    budget.limitMicroMinor = 30n;
    await expect(service.dispatch("OPENAI", "call")).resolves.toBeUndefined();
    expect(db.aIProviderCall.updateMany).toHaveBeenCalledTimes(1);
  });
  it("settles once and rejects altered usage replay", async () => {
    const { service, db, row } = fixture();
    row.state = "SETTLED";
    row.inputTokens = 10n;
    row.outputTokens = 5n;
    await service.settle("OPENAI", "call", 10n, 5n);
    await expect(service.settle("OPENAI", "call", 11n, 5n)).rejects.toThrow(
      "REPLAY_MISMATCH",
    );
    expect(db.aIProviderCall.update).not.toHaveBeenCalled();
  });
  it("blocks new admission for a stale dispatch while preserving actual settlement", async () => {
    const { service, db, row } = fixture();
    const reserved = { ...row, id: "next-call", state: "RESERVED" };
    db.aIProviderCall.findFirst.mockResolvedValueOnce(row);
    await expect(service.reserve(request)).rejects.toThrow(
      "AI_COST_ADMISSION_REQUIRED",
    );
    db.aIProviderCall.findFirst
      .mockResolvedValueOnce(reserved)
      .mockResolvedValueOnce(row);
    await expect(service.dispatch("OPENAI", reserved.id)).rejects.toThrow(
      "AI_COST_ADMISSION_REQUIRED",
    );
    const staleDispatchFilter = {
      where: {
        provider: "OPENAI",
        OR: expect.arrayContaining([
          { state: "DISPATCHED", updatedAt: { lte: expect.any(Date) } },
        ]),
      },
      select: { id: true },
    };
    expect(db.aIProviderCall.findFirst).toHaveBeenNthCalledWith(
      1,
      staleDispatchFilter,
    );
    expect(db.aIProviderCall.findFirst).toHaveBeenNthCalledWith(
      3,
      staleDispatchFilter,
    );
    expect(db.aIProviderCall.create).not.toHaveBeenCalled();
    expect(db.aIProviderCall.updateMany).not.toHaveBeenCalled();
    await expect(
      service.settle("OPENAI", row.id, 3n, 2n),
    ).resolves.toBeUndefined();
    expect(db.aIProviderCall.update).toHaveBeenCalledOnce();
  });
});
