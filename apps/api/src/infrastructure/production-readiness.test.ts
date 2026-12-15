import { it, expect, vi } from "vitest";
import { HealthController } from "./health.controller.js";
import { MetricsService } from "./metrics.service.js";
it("rejects a read-only production connection and conceals database errors", async () => {
  vi.stubEnv("NODE_ENV", "production");
  try {
    const query = vi
      .fn()
      .mockResolvedValueOnce([{ writable: false }])
      .mockRejectedValueOnce(new Error("private details"))
      .mockResolvedValueOnce([{ writable: true }]);
    const service = new HealthController(
      { $queryRawUnsafe: query } as never,
      new MetricsService(),
    );
    await expect(service.ready()).rejects.toMatchObject({ status: 503 });
    await expect(service.ready()).rejects.toMatchObject({
      response: { status: "unavailable" },
    });
    await expect(service.ready()).resolves.toEqual({ status: "ready" });
    expect(query.mock.calls[0]?.[0]).toContain("transaction_read_only");
  } finally {
    vi.unstubAllEnvs();
  }
});
