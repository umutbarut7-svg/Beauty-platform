import { describe, expect, it, vi } from "vitest";
import { CustomerResultDemandService } from "./customer-result-demand.js";

const user = {
  id: "owner",
  role: "CUSTOMER" as const,
  email: "private@example.test",
};
function setup() {
  const store = {
    createMany: vi.fn(),
    deleteMany: vi.fn(),
    findUniqueOrThrow: vi.fn().mockResolvedValue({ id: "demand" }),
    findFirst: vi.fn(),
    updateMany: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
  };
  const signals = {
    createMany: vi.fn(),
    findMany: vi.fn(),
    deleteMany: vi.fn(),
  };
  const match = vi.fn();
  const claim = vi.fn().mockResolvedValue([]);
  const demands = new CustomerResultDemandService(
    {
      $queryRawUnsafe: claim,
      $transaction: (action: (tx: unknown) => unknown) =>
        action({
          $queryRawUnsafe: vi.fn(),
          customerResultDemand: store,
          marketplaceDemandSignal: signals,
        }),
      customerResultDemand: store,
      marketplaceDemandSignal: signals,
    } as never,
    { match } as never,
  );
  return { store, signals, match, claim, demands };
}

describe("customer result demand", () => {
  it("lists only the customer's recent demands without writing signals", async () => {
    const { demands, store, match, signals } = setup();
    await expect(
      demands.list({ ...user, role: "SUPER_ADMIN" }),
    ).rejects.toMatchObject({ status: 403 });
    expect(await demands.list(user)).toEqual([]);
    expect(store.findMany).toHaveBeenCalledExactlyOnceWith({
      where: { ownerId: user.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 20,
      select: {
        id: true,
        service: true,
        resultSkill: true,
        city: true,
        matchNoticeAt: true,
      },
    });
    expect(match).not.toHaveBeenCalled();
    expect(signals.createMany).not.toHaveBeenCalled();
  });

  it("reports prior verified options and business review only for the owner's saved requests", async () => {
    const { demands, store, signals } = setup();
    store.findMany.mockResolvedValue([
      { id: "pending" },
      { id: "found" },
      { id: "reviewed" },
    ]);
    signals.findMany.mockResolvedValue([
      { sourceEntityId: "found", reviewedAt: null },
      { sourceEntityId: "reviewed", reviewedAt: new Date() },
    ]);
    expect(await demands.list(user)).toEqual([
      { id: "pending", status: "PENDING" },
      { id: "found", status: "OPTIONS_FOUND" },
      { id: "reviewed", status: "REVIEWED" },
    ]);
    expect(signals.findMany).toHaveBeenCalledWith({
      where: {
        sourceEntityType: "CUSTOMER_RESULT_DEMAND",
        sourceEntityId: { in: ["pending", "found", "reviewed"] },
      },
      select: { sourceEntityId: true, reviewedAt: true },
    });
  });

  it("runs only a claimed automatic check and stops work after owner opt-out", async () => {
    const { demands, store, claim, match, signals } = setup();
    await demands.processAutoCheck();
    expect(match).not.toHaveBeenCalled();
    expect(claim.mock.calls[0]?.[0]).toMatch(/autoCheckAttempts.*< 7/);
    store.updateMany.mockResolvedValueOnce({ count: 1 });
    await demands.stopAutoCheck(user, "owned");
    expect(store.updateMany).toHaveBeenCalledWith({
      where: { id: "owned", ownerId: user.id },
      data: { autoCheckAt: null, matchNoticeAt: null, matchNoticeReadAt: null },
    });
    expect(signals.createMany).not.toHaveBeenCalled();
  });

  it("keeps a service demand pending without a usable opening and respects existing opt-in when one returns", async () => {
    const { demands, claim, match, store, signals } = setup();
    claim.mockResolvedValue([
      {
        id: "demand",
        ownerId: user.id,
        service: "care",
        city: "istanbul",
        resultSkill: "SERVICE_ONLY",
        autoCheckAttempts: 1,
      },
    ]);
    const matchItem = {
      businessId: "business",
      professionals: [{ id: "staff" }],
      services: [{ id: "service" }],
    };
    match.mockResolvedValueOnce({
      meta: { noMatch: false },
      items: [{ ...matchItem, nextAvailabilityAt: null }],
    });
    await demands.processAutoCheck();
    expect(match).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: "SERVICE" }),
      true,
    );
    expect(store.updateMany).not.toHaveBeenCalled();
    match.mockResolvedValueOnce({
      meta: { noMatch: false },
      items: [{ ...matchItem, nextAvailabilityAt: new Date().toISOString() }],
    });
    store.updateMany.mockResolvedValueOnce({ count: 1 });
    await demands.processAutoCheck();
    expect(store.updateMany).toHaveBeenCalledTimes(1);
    expect(signals.createMany).toHaveBeenCalledTimes(1);
  });

  it("persists one in-app notice and suppresses publication after revocation or replay", async () => {
    const { demands, store, claim, match, signals } = setup();
    claim.mockResolvedValue([
      {
        id: "demand",
        ownerId: user.id,
        service: "saç",
        city: "istanbul",
        resultSkill: "BALAYAGE",
        autoCheckAttempts: 1,
      },
    ]);
    match.mockResolvedValue({
      meta: { noMatch: false },
      items: [
        {
          businessId: "business",
          professionals: [{ id: "staff" }],
          services: [{ id: "service" }],
        },
      ],
    });
    store.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 0 });
    await demands.processAutoCheck();
    await demands.processAutoCheck();
    expect(store.updateMany).toHaveBeenCalledWith({
      where: {
        id: "demand",
        ownerId: user.id,
        autoCheckAt: { not: null },
        autoCheckAttempts: 1,
        matchNoticeAt: null,
      },
      data: {
        matchNoticeAt: expect.any(Date),
        matchNoticeReadAt: null,
        autoCheckAt: null,
      },
    });
    expect(signals.createMany).toHaveBeenCalledTimes(1);
  });

  it("returns a private inbox and exact unread count without publishing another notification", async () => {
    const { demands, store, signals } = setup();
    const time = new Date("2026-12-09T12:00:00Z");
    store.findMany.mockResolvedValue([
      { id: "demand", matchNoticeAt: time, matchNoticeReadAt: null },
    ]);
    store.count.mockResolvedValue(1);
    await expect(
      demands.notices({ ...user, role: "SUPER_ADMIN" }),
    ).rejects.toMatchObject({ status: 403 });
    const result = await demands.notices(user);
    expect(result).toMatchObject({
      items: [
        { id: "demand", category: "DEMAND", createdAt: time, readAt: null },
      ],
      unreadCount: 1,
    });
    expect(store.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerId: user.id, matchNoticeAt: { not: null } },
      }),
    );
    expect(store.count).toHaveBeenCalledWith({
      where: {
        ownerId: user.id,
        matchNoticeAt: { not: null },
        matchNoticeReadAt: null,
      },
    });
    expect(signals.createMany).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain(user.email);
  });

  it("acknowledges an owned notice once and rejects foreign or withdrawn notices", async () => {
    const { demands, store } = setup();
    const time = new Date();
    store.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValue({ count: 0 });
    store.findFirst
      .mockResolvedValueOnce({ id: "owned", matchNoticeReadAt: time })
      .mockResolvedValueOnce({ id: "owned", matchNoticeReadAt: time });
    await expect(demands.markNoticeRead(user, "owned")).resolves.toEqual({
      id: "owned",
      readAt: time,
    });
    await expect(demands.markNoticeRead(user, "owned")).resolves.toEqual({
      id: "owned",
      readAt: time,
    });
    expect(store.updateMany).toHaveBeenCalledWith({
      where: {
        id: "owned",
        ownerId: user.id,
        matchNoticeAt: { not: null },
        matchNoticeReadAt: null,
      },
      data: { matchNoticeReadAt: expect.any(Date) },
    });
    await expect(demands.markNoticeRead(user, "foreign")).rejects.toMatchObject(
      { status: 404 },
    );
    expect(store.findFirst).toHaveBeenLastCalledWith({
      where: { id: "foreign", ownerId: user.id, matchNoticeAt: { not: null } },
      select: { id: true, matchNoticeReadAt: true },
    });
  });

  it("supports general service requests without claiming verified result skills", async () => {
    const { demands, store, match } = setup();
    await demands.create(user, {
      service: "Saç bakımı",
      city: "İstanbul",
      consent: true,
    });
    expect(store.createMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          resultSkill: "SERVICE_ONLY",
          ownerId: user.id,
        }),
      }),
    );
    store.findFirst.mockResolvedValue({
      service: "saç bakımı",
      city: "istanbul",
      resultSkill: "SERVICE_ONLY",
    });
    match.mockResolvedValue({ meta: { noMatch: true }, items: [] });
    await demands.check(user, "demand");
    expect(match).toHaveBeenCalledWith(
      {
        source: "TEXT",
        service: "saç bakımı",
        city: "istanbul",
        entityType: "SERVICE",
        limit: 10,
      },
      true,
    );
  });
  it("removes only an owned demand and its direct demand signals", async () => {
    const { demands, store, signals } = setup();
    store.deleteMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });
    await expect(demands.remove(user, "foreign")).rejects.toMatchObject({
      status: 404,
    });
    expect(signals.deleteMany).not.toHaveBeenCalled();
    await expect(demands.remove(user, "owned")).resolves.toEqual({
      id: "owned",
      removed: true,
    });
    expect(store.deleteMany).toHaveBeenLastCalledWith({
      where: { id: "owned", ownerId: user.id },
    });
    expect(signals.deleteMany).toHaveBeenCalledWith({
      where: {
        sourceEntityType: "CUSTOMER_RESULT_DEMAND",
        sourceEntityId: "owned",
      },
    });
  });
  it("requires opt-in and deduplicates normalized requests within an owner", async () => {
    const { demands, store } = setup();
    const draft = {
      service: "  Saç   Boyama ",
      city: "İstanbul",
      resultSkill: "BALAYAGE",
    };
    await expect(
      demands.create(user, { ...draft, consent: false as never }),
    ).rejects.toMatchObject({ status: 400 });
    expect(store.createMany).not.toHaveBeenCalled();
    expect(await demands.create(user, { ...draft, consent: true })).toEqual({
      id: "demand",
      status: "PENDING",
    });
    expect(store.createMany).toHaveBeenCalledWith({
      data: {
        ownerId: user.id,
        service: "saç boyama",
        city: "istanbul",
        resultSkill: "BALAYAGE",
      },
      skipDuplicates: true,
    });
  });

  it("prevents cross-owner reads and skips signal writes when there is no match", async () => {
    const { demands, store, match, signals } = setup();
    await expect(
      demands.check({ ...user, role: "SUPER_ADMIN" }, "demand"),
    ).rejects.toMatchObject({ status: 403 });
    await expect(demands.check(user, "other-demand")).rejects.toMatchObject({
      status: 404,
    });
    expect(store.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "other-demand", ownerId: user.id },
      }),
    );
    expect(match).not.toHaveBeenCalled();
    store.findFirst.mockResolvedValue({
      service: "saç",
      city: "istanbul",
      resultSkill: "BALAYAGE",
    });
    match.mockResolvedValue({ meta: { noMatch: true }, items: [] });
    expect(await demands.check(user, "demand")).toMatchObject({
      status: "PENDING",
      items: [],
    });
    expect(signals.createMany).not.toHaveBeenCalled();
  });

  it("writes only a deduplicated and non-identifying signal for an eligible business", async () => {
    const { demands, store, match, signals } = setup();
    store.findFirst.mockResolvedValue({
      service: "saç",
      city: "istanbul",
      resultSkill: "BALAYAGE",
    });
    const item = {
      businessId: "eligible",
      professionals: [{ id: "expert" }],
      services: [{ id: "service" }],
    };
    match.mockResolvedValue({
      meta: { noMatch: false },
      items: [{ ...item, businessId: "ineligible", professionals: [] }, item],
    });
    expect(await demands.check(user, "demand")).toMatchObject({
      status: "OPTIONS_AVAILABLE",
      city: "istanbul",
      items: [item],
    });
    const [write] = signals.createMany.mock.calls[0]!;
    expect(write).toMatchObject({
      skipDuplicates: true,
      data: [{ businessId: "eligible", evidence: {} }],
    });
    expect(JSON.stringify(write)).not.toMatch(
      /owner|private@example|BALAYAGE|istanbul/,
    );
  });
});
