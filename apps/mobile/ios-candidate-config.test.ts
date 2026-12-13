import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const requireConfig = createRequire(import.meta.url);
const resolve = requireConfig("./app.config.js") as (input: {
  config: typeof config;
}) => typeof config;
const config = {
  version: "1.0.0",
  ios: {
    bundleIdentifier: "com.example.orzell-pilot",
    appleTeamId: "EXAMPLE123",
    buildNumber: "42",
  },
};

afterEach(() => vi.unstubAllEnvs());

function approveTarget() {
  vi.stubEnv("ORZELL_SIGNED_IOS_CANDIDATE", "true");
  vi.stubEnv("ORZELL_IOS_APPROVED_BUNDLE_ID", config.ios.bundleIdentifier);
  vi.stubEnv("ORZELL_IOS_APPROVED_TEAM_ID", config.ios.appleTeamId);
  vi.stubEnv("ORZELL_IOS_APPROVED_VERSION", config.version);
  vi.stubEnv("ORZELL_IOS_APPROVED_BUILD_NUMBER", config.ios.buildNumber);
  vi.stubEnv("ORZELL_IOS_APPROVED_API_URL", "https://pilot.orzell.app/api");
  vi.stubEnv("EXPO_PUBLIC_API_URL", "https://pilot.orzell.app/api");
}

describe("signed iOS candidate Expo configuration", () => {
  it("preserves ordinary development and unsigned builds", () => {
    vi.stubEnv("ORZELL_SIGNED_IOS_CANDIDATE", "false");
    expect(resolve({ config })).toBe(config);
  });

  it("accepts the exact approved identity and HTTPS target", () => {
    approveTarget();
    expect(resolve({ config })).toBe(config);
  });

  it("rejects a missing approval or a different build number", () => {
    approveTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_TEAM_ID", undefined);
    expect(() => resolve({ config })).toThrow(/Apple team/);
    approveTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_BUILD_NUMBER", "2");
    expect(() => resolve({ config })).toThrow(/build number/);
  });

  it.each([
    "http://pilot.orzell.app/api",
    "https://127.0.0.1:9/api",
    "https://orzell.app/api",
    "https://orzell.app./api",
    "https://pilot.orzell.app/api?secret=value",
    "https://user:secret@pilot.orzell.app/api",
  ])("rejects unsafe endpoint %s even when explicitly supplied", (url) => {
    approveTarget();
    vi.stubEnv("EXPO_PUBLIC_API_URL", url);
    vi.stubEnv("ORZELL_IOS_APPROVED_API_URL", url);
    expect(() => resolve({ config })).toThrow(/isolated HTTPS/);
  });

  it("fails before packaging on a missing or substituted API URL", () => {
    approveTarget();
    vi.stubEnv("EXPO_PUBLIC_API_URL", undefined);
    expect(() => resolve({ config })).toThrow(/explicit isolated HTTPS/);
    vi.stubEnv("EXPO_PUBLIC_API_URL", "https://other.orzell.app/api");
    expect(() => resolve({ config })).toThrow(/approved isolated HTTPS/);
  });
});
