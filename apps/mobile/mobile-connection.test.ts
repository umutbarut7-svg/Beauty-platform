import { expect, it, vi } from "vitest";
import { connectMobile } from "./mobile-connection";

it("blocks missing, insecure or local iOS release endpoints before login", () => {
  const create = vi.fn((url: string) => url);
  for (const url of [
    undefined,
    "",
    "http://api.example.org",
    "https://localhost.:3001",
    "https://127.1",
    "https:///api.example.org",
    "https://[::1]",
    "https://[::ffff:127.0.0.1]",
    "https://api.example.org?",
    "https://user@api.example.org",
    "https://api.example.org/#x",
    "https://bad host",
  ]) {
    expect(connectMobile(url, true, create)).toBeNull();
  }
  expect(create).not.toHaveBeenCalled();
});
it("preserves HTTPS API paths and development defaults", () => {
  const address = "https://api.example.org:8443/v1";
  expect(connectMobile(address, true, String)).toBe(address);
  expect(connectMobile(undefined, false, String)).toBe("http://127.0.0.1:3001");
});
it("handles client configuration rejection without crashing app startup", () => {
  expect(
    connectMobile("https://api.example.org", true, () => {
      throw new Error("invalid configuration");
    }),
  ).toBeNull();
});
