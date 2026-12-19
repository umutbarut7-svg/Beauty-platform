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

it("keeps credentials out of object copies and drops unnecessary account fields", async () => {
  const api = new MvpApiClient("https://example.invalid", async () =>
    Response.json({
      accessToken: "secret-access",
      refreshToken: "secret-refresh",
      user: { id: "demo", role: "CUSTOMER", email: "demo@example.invalid" },
    }),
  );
  expect(
    await api.signIn("login", " Demo@example.invalid ", "fixture"),
  ).toEqual({ id: "demo", role: "CUSTOMER" });
  expect(JSON.stringify({ ...api })).not.toContain("secret-");
});
it("never installs partial credentials or another account's sign-in response", async () => {
  for (const bad of [
    { user: { id: "demo", role: "CUSTOMER", email: "other@example.invalid" } },
    { user: { id: "", role: "CUSTOMER" } },
    { accessToken: "" },
    { refreshToken: " " },
  ]) {
    const request = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          accessToken: "test-access",
          refreshToken: "test-refresh",
          user: { id: "demo", role: "CUSTOMER" },
          ...bad,
        }),
      )
      .mockResolvedValueOnce(Response.json({}));
    const api = new MvpApiClient("https://example.invalid", request);
    await expect(
      api.signIn("login", "demo@example.invalid", "fixture"),
    ).rejects.toMatchObject({ status: 502 });
    await api.request("/auth/me");
    expect(request.mock.calls[1]?.[1].headers.authorization).toBeUndefined();
  }
});
