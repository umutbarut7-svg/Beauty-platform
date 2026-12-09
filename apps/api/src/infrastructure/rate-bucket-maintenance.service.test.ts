import { describe, expect, it, vi } from "vitest";
import { RateBucketMaintenanceService } from "./rate-bucket-maintenance.service.js";

function setup(abuse = 0n, api = 0n) {
  const db = {
    $queryRawUnsafe: vi.fn().mockResolvedValue([{ abuse, api }]),
  };
  return { db, service: new RateBucketMaintenanceService(db as never) };
}

describe("expired rate bucket maintenance", () => {
  it("uses a bounded parameter and database time with a retention grace period", async () => {
    const { db, service } = setup(3n, 2n);
    await expect(service.pruneExpired()).resolves.toEqual({
      abuseDeleted: "3",
      apiDeleted: "2",
      batchSize: 250,
      batchFilled: false,
    });
    expect(db.$queryRawUnsafe).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("INTERVAL '24 hours'"),
      250,
    );
    const sql = db.$queryRawUnsafe.mock.calls[0]![0] as string;
    expect(sql.match(/DELETE FROM "[^"]+"/g)).toEqual([
      'DELETE FROM "AbuseLimitBucket"',
      'DELETE FROM "APIRateLimitBucket"',
    ]);
    expect(sql.match(/LIMIT \$1 FOR UPDATE OF b SKIP LOCKED/g)).toHaveLength(2);
    expect(sql.match(/"expiresAt" < cutoff.at/g)).toHaveLength(4);
  });

  it.each([0, -1, 1001, 1.5, NaN, Infinity])(
    "rejects an invalid batch size: %s",
    async (batchSize) => {
      const { db, service } = setup();
      await expect(service.pruneExpired(batchSize)).rejects.toThrow(
        "Invalid rate bucket maintenance batch size",
      );
      expect(db.$queryRawUnsafe).not.toHaveBeenCalled();
    },
  );

  it("reports a full batch without claiming the backlog is cleared", async () => {
    const { service } = setup(10n, 2n);
    await expect(service.pruneExpired(10)).resolves.toMatchObject({
      batchFilled: true,
      abuseDeleted: "10",
      apiDeleted: "2",
    });
  });

  it("rejects inconsistent counts", async () => {
    const { service } = setup(11n, 0n);
    await expect(service.pruneExpired(10)).rejects.toThrow(
      "Invalid rate bucket maintenance result",
    );
  });

  it("propagates a database failure without claiming deletion", async () => {
    const { service, db } = setup();
    db.$queryRawUnsafe.mockRejectedValue(new Error("Database unavailable"));
    await expect(service.pruneExpired()).rejects.toThrow(
      "Database unavailable",
    );
  });
});
