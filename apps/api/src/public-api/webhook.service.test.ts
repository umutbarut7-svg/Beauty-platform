import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebhookService } from "./webhook.service.js";
describe("WebhookService", () => {
  beforeEach(() => {
    process.env.WEBHOOK_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  });
  afterEach(() => delete process.env.WEBHOOK_ENCRYPTION_KEY);
  it("signs and verifies versioned payloads without persisting plaintext secrets", () => {
    const service = new WebhookService({} as never),
      timestamp = String(Math.floor(Date.now() / 1000)),
      body = '{"eventId":"e"}',
      signature = service.sign("secret", timestamp, body);
    expect(service.verify("secret", timestamp, body, signature)).toBe(true);
    expect(service.verify("wrong", timestamp, body, signature)).toBe(false);
  });
  it("rejects private, localhost, credentialed, and insecure webhook URLs", async () => {
    const service = new WebhookService({} as never);
    for (const url of [
      "http://example.com/hook",
      "https://localhost/hook",
      "https://user:pass@example.com/hook",
      "https://127.0.0.1/hook",
    ])
      await expect(service.validateUrl(url)).rejects.toThrow("Unsafe");
  });
  it("uses deterministic bounded exponential retry", () => {
    const service = new WebhookService({} as never),
      now = new Date("2026-01-01T00:00:00Z");
    expect(service.nextAttempt(1, now).toISOString()).toBe(
      "2026-01-01T00:01:00.000Z",
    );
    expect(service.nextAttempt(20, now).toISOString()).toBe(
      "2026-01-01T01:00:00.000Z",
    );
  });
  it.each(["DELIVERED", "FAILED"])(
    "ignores late results for %s deliveries",
    async (status) => {
      const delivery = { id: "delivery", status };
      const tx = {
        $queryRawUnsafe: vi.fn(),
        webhookDelivery: {
          findUnique: vi.fn().mockResolvedValue(delivery),
          update: vi.fn(),
        },
        webhookAttempt: { create: vi.fn() },
      };
      const service = new WebhookService({
        $transaction: (callback: (transaction: typeof tx) => unknown) =>
          callback(tx),
      } as never);
      await expect(
        service.recordAttempt("delivery", 503, null),
      ).resolves.toEqual(delivery);
      expect(tx.$queryRawUnsafe).toHaveBeenCalledExactlyOnceWith(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        "webhook-delivery:delivery",
      );
      expect(tx.webhookAttempt.create).not.toHaveBeenCalled();
      expect(tx.webhookDelivery.update).not.toHaveBeenCalled();
    },
  );
  it("creates a stable versioned envelope", () => {
    const service = new WebhookService({} as never);
    expect(
      service.envelope(
        "booking.created.v1",
        "b",
        { type: "booking", id: "x" },
        {},
      ),
    ).toMatchObject({
      eventType: "booking.created.v1",
      version: 1,
      businessId: "b",
      resource: { id: "x" },
    });
  });
});
