import { afterEach, describe, expect, it, vi } from "vitest";
import { AIRateLimitService } from "./ai-rate-limit.service.js";

afterEach(() => vi.unstubAllEnvs());

describe("AI rate limit configuration", () => {
  it.each(["NaN", "Infinity", "-1", "0", "0.5", ""])(
    "rejects invalid limit %s before consuming quota",
    async (limit) => {
      vi.stubEnv("AI_RATE_LIMIT_PER_MINUTE", limit);
      const consume = vi.fn();
      const service = new AIRateLimitService({ consume } as never);
      await expect(
        service.consume(
          {
            businessId: "b",
            user: { id: "u", email: "u@x.test", role: "CUSTOMER" },
          },
          "s",
          "BOOKING",
        ),
      ).rejects.toThrow("AI_RATE_LIMIT_INVALID_CONFIGURATION");
      expect(consume).not.toHaveBeenCalled();
    },
  );
});
