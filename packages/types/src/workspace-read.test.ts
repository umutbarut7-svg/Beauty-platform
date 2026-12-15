import { it, expect, vi } from "vitest";
import { MvpApiClient } from "./mvp-client.js";
it("shares only simultaneous overview reads and never reuses them across logout", async () => {
  const transport = vi.fn(async () => Response.json({ ok: true }));
  const api = new MvpApiClient("https://example.test", transport);
  const path = "/businesses/a/financial/daily-close";
  await Promise.all([api.request(path), api.request(path)]);
  expect(transport).toHaveBeenCalledTimes(1);
  const old = api.request(path).catch(() => null);
  api.clear();
  await Promise.all([old, api.request(path)]);
  expect(transport).toHaveBeenCalledTimes(3);
});
