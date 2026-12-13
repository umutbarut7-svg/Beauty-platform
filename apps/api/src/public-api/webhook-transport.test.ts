import { describe, expect, it, vi } from "vitest";
import { resolveWebhookAddresses } from "./webhook-transport.js";

describe("bounded webhook DNS resolution", () => {
  it("retains the resolved public address for pinned transport", async () => {
    const addresses = [{ address: "8.8.8.8", family: 4 }];
    const resolve = vi.fn().mockResolvedValue(addresses);
    await expect(
      resolveWebhookAddresses("example.test", 100, resolve),
    ).resolves.toEqual(addresses);
    expect(resolve).toHaveBeenCalledWith("example.test");
  });

  it("rejects mixed private and public DNS answers", async () => {
    const resolve = vi.fn().mockResolvedValue([
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);
    await expect(
      resolveWebhookAddresses("example.test", 100, resolve),
    ).rejects.toThrow("Unsafe webhook network target");
  });

  it("does not wait indefinitely for a stalled resolver", async () => {
    const resolve = vi.fn(
      () => new Promise<{ address: string; family: number }[]>(() => {}),
    );
    await expect(
      resolveWebhookAddresses("example.test", 5, resolve),
    ).rejects.toThrow("Webhook DNS timeout");
  });

  it("rejects empty resolution", async () => {
    await expect(
      resolveWebhookAddresses(
        "example.test",
        100,
        vi.fn().mockResolvedValue([]),
      ),
    ).rejects.toThrow("Unsafe webhook network target");
  });
});
