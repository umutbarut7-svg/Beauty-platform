import { afterEach, describe, expect, it, vi } from "vitest";
import { MvpService } from "./mvp.service.js";
import { PassportWorker } from "./passport-worker.service.js";
import { BackgroundJobsService } from "../infrastructure/background-jobs.service.js";
import { MetricsService } from "../infrastructure/metrics.service.js";
const user = { id: "u", email: "u@example.test", role: "CUSTOMER" as const };
afterEach(() => vi.unstubAllEnvs());
it("projects approved portfolio links into the public catalogue without exposing approver metadata", async () => {
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  const links = ["https://www.instagram.com/p/Example123/"];
  const staff = [
    {
      id: "p",
      displayName: "CI",
      title: "Expert",
      portfolioLinks: links,
      portfolioApprovedAt: new Date(),
      portfolioApprovedBy: "private-owner",
      publicAvatarUrl: "https://media.example.org/portrait.jpg",
      publicAvatarApprovedAt: new Date(),
      publicAvatarApprovedBy: "private-portrait-approver",
      avatarUrl: "https://media.example.org/private.jpg",
      locations: [{ locationId: "l" }],
      services: [{ serviceId: "s" }],
      email: "private@example.test",
    },
    {
      id: "q",
      displayName: "Other",
      title: null,
      portfolioLinks: links,
      portfolioApprovedAt: null,
      portfolioApprovedBy: null,
      avatarUrl: "https://media.example.org/private-other.jpg",
      publicAvatarUrl: "https://media.example.org/not-approved.jpg",
      locations: [],
      services: [],
    },
  ];
  const findFirst = vi
    .fn()
    .mockResolvedValue({ id: "b", isVerified: true, staff });
  const service = new MvpService(
    { business: { findFirst } } as never,
    {} as never,
    {} as never,
  );
  const catalog = await service.catalog("b");
  expect(catalog.staff).toEqual([
    {
      id: "p",
      displayName: "CI",
      title: "Expert",
      locations: [{ locationId: "l" }],
      services: [{ serviceId: "s" }],
      portfolioLinks: links,
      publicAvatarUrl: "https://media.example.org/portrait.jpg",
    },
    {
      id: "q",
      displayName: "Other",
      title: null,
      locations: [],
      services: [],
      portfolioLinks: [],
    },
  ]);
  findFirst.mockResolvedValueOnce({ id: "b", isVerified: false, staff });
  const unverifiedCatalog = await service.catalog("b");
  expect(unverifiedCatalog.staff).toHaveLength(staff.length);
  expect(
    unverifiedCatalog.staff.every(
      (person: { publicAvatarUrl?: string }) => !("publicAvatarUrl" in person),
    ),
  ).toBe(true);
  expect(findFirst.mock.calls[0]?.[0].where).toEqual({
    id: "b",
    status: "ACTIVE",
    isPublic: true,
  });
});
describe("MVP fail-closed boundaries (unit doubles only)", () => {
  it("keeps private workflows disabled unless explicitly enabled", async () => {
    vi.stubEnv("STAGE33_MVP_ENABLED", "false");
    const service = new MvpService({} as never, {} as never, {} as never);
    expect(service.capabilities().privatePhotos.available).toBe(false);
    await expect(service.passport(user)).rejects.toThrow(
      "MVP_FEATURE_DISABLED",
    );
  });
  it("denies result mutation before accessing the transaction without business authority", async () => {
    vi.stubEnv("STAGE33_MVP_ENABLED", "true");
    const db = { $transaction: vi.fn() };
    const appointments = { get: vi.fn() };
    const service = new MvpService(
      db as never,
      appointments as never,
      {
        assertBusinessAccess: vi.fn().mockRejectedValue(new Error("denied")),
      } as never,
    );
    await expect(
      service.recordResult(user, "b", "a", {
        summary: "test",
        idempotencyKey: "k",
      }),
    ).rejects.toThrow("denied");
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(appointments.get).not.toHaveBeenCalled();
  });
  it("does not allow administrator role to supply another customer's voice", async () => {
    vi.stubEnv("STAGE33_MVP_ENABLED", "true");
    const db = {
      appointment: { findFirst: vi.fn().mockResolvedValue(null) },
      $transaction: vi.fn(),
    };
    const service = new MvpService(db as never, {} as never, {} as never);
    await expect(
      service.satisfy({ ...user, role: "SUPER_ADMIN" }, "b", "a", {
        outcome: "SATISFIED",
        idempotencyKey: "k",
      }),
    ).rejects.toThrow("Only the booking customer");
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("does not publish a forged tenant/actor result job", async () => {
    vi.stubEnv("STAGE33_MVP_ENABLED", "true");
    const db = {
      beautyJobResult: {
        findFirst: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn(),
      },
      $transaction: vi.fn(async (f) => f(db)),
    };
    const worker = new PassportWorker(db as never, {} as never);
    await expect(
      worker.publish({
        id: "j",
        businessId: "foreign",
        actorId: "attacker",
        type: "MVP_PASSPORT_PUBLISH_V1",
        payload: { resultId: "r" },
        correlationId: "c",
        attempts: 1,
        maxAttempts: 3,
      }),
    ).rejects.toThrow("AuthorizationDenied");
    expect(db.beautyJobResult.updateMany).not.toHaveBeenCalled();
  });
  it("does not claim other consumers' jobs from the shared queue", async () => {
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    expect(await service.processNext(true)).toBe(false);
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
    service.register("MVP_PASSPORT_PUBLISH_V1", async () => {});
    expect(await service.processNext(true)).toBe(false);
    expect(db.$queryRawUnsafe.mock.calls[0]?.[0]).toContain(
      '"type" = ANY($1::text[])',
    );
    expect(db.$queryRawUnsafe.mock.calls[0]?.[1]).toEqual([
      "MVP_PASSPORT_PUBLISH_V1",
    ]);
  });
});

it("paginates published passport results without accepting a foreign cursor", async () => {
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  const createdAt = new Date("2026-12-03T12:00:00Z");
  const rows = Array.from({ length: 51 }, (_, i) => ({
    id: `result-${51 - i}`,
    createdAt,
    appointment: { startsAt: createdAt },
  }));
  const findFirst = vi
    .fn()
    .mockResolvedValueOnce(rows[49])
    .mockResolvedValueOnce(null);
  const findMany = vi
    .fn()
    .mockResolvedValueOnce(rows)
    .mockResolvedValueOnce(rows.slice(50));
  const service = new MvpService(
    { beautyJobResult: { findFirst, findMany } } as never,
    {} as never,
    {} as never,
  );
  const first = await service.passport(user);
  expect(first.items).toHaveLength(50);
  expect(first.nextCursor).toBe("result-2");
  await expect(
    service.passport(user, first.nextCursor!),
  ).resolves.toMatchObject({
    items: [expect.objectContaining({ id: rows[50]?.id })],
    nextCursor: null,
  });
  await expect(service.passport(user, "foreign")).rejects.toThrow(
    "Passport cursor not found",
  );
  expect(findFirst).toHaveBeenLastCalledWith(
    expect.objectContaining({
      where: {
        id: "foreign",
        passportPublishedAt: { not: null },
        appointment: { customer: { userId: user.id }, status: "COMPLETED" },
      },
    }),
  );
  expect(findMany).toHaveBeenLastCalledWith(
    expect.objectContaining({
      orderBy: [{ appointment: { startsAt: "desc" } }, { id: "desc" }],
      where: expect.objectContaining({
        OR: [
          { appointment: { startsAt: { lt: createdAt } } },
          { appointment: { startsAt: createdAt }, id: { lt: "result-2" } },
        ],
      }),
    }),
  );
  expect(findMany).toHaveBeenCalledTimes(2);
});
