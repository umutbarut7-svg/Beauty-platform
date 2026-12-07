import { describe, expect, it } from "vitest";
import {
  isAllowedWebhookAddress,
  validateWebhookAddresses,
} from "./webhook-egress-guard.js";

describe("webhook egress guard", () => {
  it.each(["8.8.8.8", "1.1.1.1"])("accepts public IPv4 %s", (ip) => {
    expect(isAllowedWebhookAddress(ip)).toBe(true);
  });
  it.each([
    "0.0.0.0", "10.0.0.1", "127.0.0.1", "169.254.169.254",
    "172.16.0.1", "192.168.0.1", "100.64.0.1", "198.18.0.1",
    "198.51.100.1", "203.0.113.1", "224.0.0.1",
    "255.255.255.255", "::1", "::ffff:127.0.0.1", "invalid",
  ])("rejects unsafe or unsupported address %s", (ip) => {
    expect(isAllowedWebhookAddress(ip)).toBe(false);
  });
  it("rejects mixed DNS answers", () => {
    expect(validateWebhookAddresses(["8.8.8.8", "127.0.0.1"])).toBe(false);
  });
  it("rejects empty DNS answers", () => {
    expect(validateWebhookAddresses([])).toBe(false);
  });
});

import { it as regression } from "vitest";
regression("rejects TEST-NET-1", () => {
  expect(isAllowedWebhookAddress("192.0.2.1")).toBe(false);
});
