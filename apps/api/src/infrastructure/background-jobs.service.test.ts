import { describe, expect, it, vi } from "vitest";
import { BackgroundJobsService } from "./background-jobs.service.js";
import { MetricsService } from "./metrics.service.js";

describe("BackgroundJobsService", () => {
  it("enqueues with tenant-scoped idempotency and atomically completes a claimed job", async () => {
    const db = {
      backgroundJob: {
        upsert: vi.fn().mockResolvedValue({}),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $queryRawUnsafe: vi.fn().mockResolvedValue([
        {
          id: "j1",
          businessId: "a",
          type: "notify",
          payload: {},
          attempts: 1,
          maxAttempts: 3,
          correlationId: "correlation-1",
          actorId: "actor-1",
        },
      ]),
    };
    const metrics = new MetricsService();
    const service = new BackgroundJobsService(db as never, metrics);
    await service.enqueue({
      businessId: "a",
      type: "notify",
      idempotencyKey: "event-1",
      payload: {},
    });
    expect(db.backgroundJob.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId_type_idempotencyKey: {
            businessId: "a",
            type: "notify",
            idempotencyKey: "event-1",
          },
        },
      }),
    );
    service.register("notify", vi.fn().mockResolvedValue(undefined));
    await expect(service.processNext()).resolves.toBe(true);
    expect(db.$queryRawUnsafe.mock.calls[0]?.[0]).toContain(
      "FOR UPDATE SKIP LOCKED",
    );
    expect(db.backgroundJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "SUCCEEDED" }),
      }),
    );
  });
  it("uses bounded retries and dead-letters exhausted jobs", async () => {
    const db = {
      backgroundJob: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      $queryRawUnsafe: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: "j1",
            businessId: "a",
            type: "fail",
            payload: {},
            attempts: 1,
            maxAttempts: 2,
            correlationId: "correlation-1",
            actorId: null,
          },
        ])
        .mockResolvedValueOnce([
          {
            id: "j1",
            businessId: "a",
            type: "fail",
            payload: {},
            attempts: 2,
            maxAttempts: 2,
            correlationId: "correlation-1",
            actorId: null,
          },
        ]),
    };
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    service.register(
      "fail",
      vi.fn().mockRejectedValue(new Error("secret details\nline")),
    );
    await service.processNext();
    expect(db.backgroundJob.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: "RETRYING" }),
      }),
    );
    await service.processNext();
    expect(db.backgroundJob.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "DEAD_LETTER",
          lastError: "Error",
        }),
      }),
    );
  });
  it.each([true, false])(
    "ignores a superseded attempt (handler succeeds: %s)",
    async (succeeds) => {
      const db = {
        backgroundJob: { updateMany: vi.fn().mockResolvedValue({ count: 0 }) },
        $queryRawUnsafe: vi.fn().mockResolvedValue([
          {
            id: "j1",
            businessId: "a",
            type: "notify",
            attempts: 1,
            maxAttempts: 3,
          },
        ]),
      };
      const metrics = new MetricsService();
      const recorded = vi.spyOn(metrics, "job");
      const service = new BackgroundJobsService(db as never, metrics);
      service.register("notify", async () => {
        if (!succeeds) throw new Error("handler failed");
      });

      await expect(service.processNext()).resolves.toBe(true);
      expect(db.backgroundJob.updateMany).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          where: { id: "j1", status: "PROCESSING", attempts: 1 },
        }),
      );
      expect(recorded).not.toHaveBeenCalled();
    },
  );
  it("stops claiming work during graceful shutdown", async () => {
    const db = { $queryRawUnsafe: vi.fn() };
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    service.onModuleDestroy();
    await expect(service.processNext()).resolves.toBe(false);
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });
});

describe("exhausted worker attempt boundary", () => {
  it("quarantines a stale final attempt without claiming it for another execution", async () => {
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    const handler = vi.fn();
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    service.register("notify", handler);
    await expect(service.processNext()).resolves.toBe(false);
    const sql = db.$queryRawUnsafe.mock.calls[0]![0] as string;
    expect(sql).toContain('"attempts" >= "maxAttempts"');
    expect(sql).toContain('"attempts" < "maxAttempts"');
    expect(sql).not.toContain('"attempts" <= "maxAttempts"');
    expect(sql).toContain("'FinalAttemptOutcomeUnknown'");
    expect(sql).toContain("'DEAD_LETTER'");
    expect(sql).toContain("FOR UPDATE SKIP LOCKED LIMIT 25");
    expect(handler).not.toHaveBeenCalled();
  });

  it("restricts both claim and quarantine to registered handlers when requested", async () => {
    const db = { $queryRawUnsafe: vi.fn().mockResolvedValue([]) };
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    service.register("notify", vi.fn());
    await service.processNext(true);
    expect(db.$queryRawUnsafe).toHaveBeenCalledExactlyOnceWith(
      expect.any(String),
      ["notify"],
    );
    const sql = db.$queryRawUnsafe.mock.calls[0]![0] as string;
    expect(sql.match(/"type" = ANY\(\$1::text\[\]\)/g)).toHaveLength(2);
  });

  it("does not query for registered work when no handlers exist", async () => {
    const db = { $queryRawUnsafe: vi.fn() };
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    await expect(service.processNext(true)).resolves.toBe(false);
    expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
  });

  it("can still complete a legitimate final attempt without an additional retry", async () => {
    const job = {
      id: "final",
      businessId: "a",
      type: "notify",
      payload: {},
      attempts: 3,
      maxAttempts: 3,
      correlationId: "c",
      actorId: null,
    };
    const db = {
      $queryRawUnsafe: vi.fn().mockResolvedValue([job]),
      backgroundJob: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    };
    const handler = vi.fn().mockResolvedValue(undefined);
    const service = new BackgroundJobsService(
      db as never,
      new MetricsService(),
    );
    service.register("notify", handler);
    await expect(service.processNext()).resolves.toBe(true);
    expect(handler).toHaveBeenCalledExactlyOnceWith(job);
    expect(db.backgroundJob.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "final", status: "PROCESSING", attempts: 3 },
        data: expect.objectContaining({ status: "SUCCEEDED" }),
      }),
    );
  });
});
