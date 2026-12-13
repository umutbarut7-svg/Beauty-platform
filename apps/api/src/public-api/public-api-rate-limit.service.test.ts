/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { PublicApiRateLimitService } from "./public-api-rate-limit.service.js";
import {
  boundedPublicOperation,
  publicApiOperation,
} from "./public-api-operation.js";

const principal: any = { clientId: "client", businessId: "tenant" };

function fixture(aggregate = 0, operation = 0) {
  const tx = {
    $queryRawUnsafe: vi.fn(),
    aPIRateLimitBucket: {
      findUnique: vi
        .fn()
        .mockResolvedValueOnce({ count: aggregate })
        .mockResolvedValueOnce({ count: operation }),
      upsert: vi
        .fn()
        .mockResolvedValueOnce({ count: aggregate + 1 })
        .mockResolvedValueOnce({ count: operation + 1 }),
    },
  };
  const db = { $transaction: vi.fn((cb: any) => cb(tx)) };
  return { tx, db, service: new PublicApiRateLimitService(db as never) };
}

describe("PublicApiRateLimitService", () => {
  it("uses a common client lock and increments both bounded buckets", async () => {
    const { tx, service } = fixture();
    const result = await service.consume(principal, "GET /business");
    expect(result.limit).toBe(120);
    expect(result.remaining).toBe(119);
    expect(tx.$queryRawUnsafe).toHaveBeenCalledExactlyOnceWith(
      "SELECT pg_advisory_xact_lock(hashtext($1))::text",
      JSON.stringify(["public-api-client-rate", "tenant", "client"]),
    );
    expect(tx.aPIRateLimitBucket.upsert).toHaveBeenCalledTimes(2);
    for (const [index, operation] of ["ALL", "GET /business"].entries()) {
      expect(tx.aPIRateLimitBucket.upsert).toHaveBeenNthCalledWith(
        index + 1,
        expect.objectContaining({
          create: expect.objectContaining({
            clientId: "client",
            businessId: "tenant",
            operation,
            count: 1,
          }),
        }),
      );
    }
  });

  it.each([
    [0, 120],
    [600, 0],
  ])(
    "rejects exhausted aggregate or operation quota without incrementing: %i/%i",
    async (aggregate, operation) => {
      const { tx, service } = fixture(aggregate, operation);
      await expect(
        service.consume(principal, "GET /business"),
      ).rejects.toMatchObject({ status: 429 });
      expect(tx.aPIRateLimitBucket.upsert).not.toHaveBeenCalled();
    },
  );

  it("returns the stricter remaining quota", async () => {
    const { service } = fixture(599, 0);
    await expect(
      service.consume(principal, "GET /business"),
    ).resolves.toMatchObject({ remaining: 0 });
  });

  it("collapses arbitrary or reserved operation strings to a shared unknown bucket", async () => {
    const { tx, service } = fixture();
    await service.consume(principal, "GET /bookings/secret-id");
    expect(tx.aPIRateLimitBucket.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        create: expect.objectContaining({ operation: "UNKNOWN" }),
      }),
    );
    expect(boundedPublicOperation("ALL")).toBe("UNKNOWN");
  });
});

describe("public API operation identifiers", () => {
  it("uses stable handler-owned templates rather than request IDs or query strings", () => {
    expect(publicApiOperation("booking")).toBe("GET /bookings/:id");
    expect(publicApiOperation("cancelBooking")).toBe("DELETE /bookings/:id");
    expect(publicApiOperation("unknownHandler")).toBe("UNKNOWN");
    expect(publicApiOperation("constructor")).toBe("UNKNOWN");
    expect(publicApiOperation("__proto__")).toBe("UNKNOWN");
  });
});
