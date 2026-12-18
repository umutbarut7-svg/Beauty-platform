import { it, expect, vi } from "vitest";
import { MvpApiClient } from "./mvp-client.js";

const signedIn = () =>
  Response.json({
    accessToken: "synthetic",
    refreshToken: "fixture",
    user: { id: "demo", role: "CUSTOMER" },
  });
const denied = () => new Response(null, { status: 401 });
it("expires the signed-in surface once when concurrent background calls are denied", async () => {
  const notify = vi.fn();
  const api = new MvpApiClient("https://example.invalid", async (url) =>
    String(url).endsWith("/login") ? signedIn() : denied(),
  );
  const stop = api.onSessionExpired(notify);
  await api.signIn("login", "demo@example.invalid", "fixture");
  await Promise.allSettled([
    api.request("/ticket-desk"),
    api.request("/mvp/v1/capabilities"),
  ]);
  expect(notify).toHaveBeenCalledTimes(1);
  stop();
  await api.signIn("login", "demo@example.invalid", "fixture");
  await expect(api.request("/ticket-desk")).rejects.toMatchObject({
    status: 401,
  });
  expect(notify).toHaveBeenCalledTimes(1);
});
it("ignores failed login and a previous session's late 401 after account switch", async () => {
  const notify = vi.fn();
  let resolve!: (response: Response) => void;
  const late = new Promise<Response>((done) => {
    resolve = done;
  });
  const api = new MvpApiClient("https://example.invalid", async (url) =>
    String(url).endsWith("/login")
      ? signedIn()
      : String(url).endsWith("/register")
        ? denied()
        : late,
  );
  api.onSessionExpired(notify);
  await expect(
    api.signIn("register", "demo@example.invalid", "fixture"),
  ).rejects.toMatchObject({ status: 401 });
  await api.signIn("login", "demo@example.invalid", "fixture");
  const old = api.request("/ticket-desk");
  await api.signIn("login", "second@example.invalid", "fixture");
  resolve(denied());
  await expect(old).rejects.toThrow("Oturum değişti");
  expect(notify).not.toHaveBeenCalled();
});
