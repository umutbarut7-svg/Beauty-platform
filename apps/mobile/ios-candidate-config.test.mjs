import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

const requireConfig = createRequire(import.meta.url);
const resolve = requireConfig("./app.config.js");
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
  vi.stubEnv("ORZELL_IOS_APPROVED_SOURCE_SHA", "a".repeat(40));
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
    expect(resolve({ config })).toMatchObject({
      ...config,
      ios: {
        ...config.ios,
        infoPlist: {
          ORZELLApprovedSourceSHA: "a".repeat(40),
          ORZELLApprovedAPIURL: "https://pilot.orzell.app/api",
        },
      },
    });
  });

  it("requires the approved full source when preparing a signed archive", () => {
    approveTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_SOURCE_SHA", "abcdef");
    expect(() => resolve({ config })).toThrow(/approved source SHA/);
  });

  it("requires exact approval for acquisition links in a signed archive", () => {
    approveTarget();
    vi.stubEnv("EXPO_PUBLIC_ORZELL_EVERYWHERE_ENABLED", "true");
    vi.stubEnv("EXPO_PUBLIC_ORZELL_NATIVE_SERVICE_LINKS_ENABLED", "true");
    vi.stubEnv("EXPO_PUBLIC_ORZELL_WEB_ORIGIN", "https://links.orzell.app");
    vi.stubEnv("ORZELL_IOS_APPROVED_WEB_ORIGIN", "https://pilot.orzell.app");
    expect(() => resolve({ config })).toThrow(/approved HTTPS origin/);
    vi.stubEnv("ORZELL_IOS_APPROVED_WEB_ORIGIN", "https://links.orzell.app");
    expect(resolve({ config }).ios.associatedDomains).toEqual([
      "applinks:links.orzell.app",
    ]);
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

  it.each([
    ["https://192.168.1.106:8443", "192.168.1.106", true],
    ["https://192.168.1.106:8443", undefined, false],
    ["https://192.168.1.106:8443", "192.168.1.105", false],
    ["https://192.168.1.106:443", "192.168.1.106", false],
    ["https://8.8.8.8:8443", "8.8.8.8", false],
  ])(
    "validates the dedicated LAN IP opt-in for %s (%s)",
    (url, ip, allowed) => {
      approveTarget();
      vi.stubEnv("ORZELL_IOS_ACCEPTANCE_LAN_IP", ip);
      vi.stubEnv("EXPO_PUBLIC_API_URL", url);
      vi.stubEnv("ORZELL_IOS_APPROVED_API_URL", url);
      if (allowed)
        expect(resolve({ config }).ios.infoPlist.ORZELLApprovedAPIURL).toBe(
          url,
        );
      else expect(() => resolve({ config })).toThrow(/isolated HTTPS/);
    },
  );

  it("accepts the signed release on the approved ORZELL production API", () => {
    approveTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_PRODUCTION_HOST", "orzell.app");
    vi.stubEnv("ORZELL_IOS_APPROVED_API_URL", "https://orzell.app/api");
    vi.stubEnv("EXPO_PUBLIC_API_URL", "https://orzell.app/api");
    expect(resolve({ config })).toMatchObject(config);
  });

  it.each([
    ["https://orzell.app/api?flag=1", "orzell.app", undefined],
    ["https://orzell.app/api", "other.orzell.app", undefined],
    ["http://orzell.app/api", "orzell.app", undefined],
    ["https://orzell.app:8443/api", "orzell.app", undefined],
    ["https://outside.example/api", "outside.example", undefined],
    ["https://orzell.app/api", "orzell.app", "192.168.1.106"],
  ])("rejects an unexpected production API %s", (endpoint, host, lanIp) => {
    approveTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_PRODUCTION_HOST", host);
    vi.stubEnv("ORZELL_IOS_APPROVED_API_URL", endpoint);
    vi.stubEnv("EXPO_PUBLIC_API_URL", endpoint);
    vi.stubEnv("ORZELL_IOS_ACCEPTANCE_LAN_IP", lanIp);
    expect(() => resolve({ config })).toThrow(/production API/);
  });

  it("keeps signed target checks mandatory in production mode", () => {
    vi.stubEnv("ORZELL_SIGNED_IOS_CANDIDATE", "false");
    vi.stubEnv("ORZELL_IOS_APPROVED_PRODUCTION_HOST", "orzell.app");
    expect(() => resolve({ config })).toThrow(/requires signed iOS/);
  });

  it("fails before packaging on a missing or substituted API URL", () => {
    approveTarget();
    vi.stubEnv("EXPO_PUBLIC_API_URL", undefined);
    expect(() => resolve({ config })).toThrow(/explicit isolated HTTPS/);
    vi.stubEnv("EXPO_PUBLIC_API_URL", "https://other.orzell.app/api");
    expect(() => resolve({ config })).toThrow(/approved isolated HTTPS/);
  });
});

describe("unsigned iOS acceptance configuration", () => {
  function approveUnsignedTarget() {
    approveTarget();
    vi.stubEnv("ORZELL_SIGNED_IOS_CANDIDATE", "false");
    vi.stubEnv("ORZELL_UNSIGNED_IOS_CANDIDATE", "true");
  }

  it("binds the isolated API and SHA without signed metadata", () => {
    approveUnsignedTarget();
    const info = resolve({ config }).ios.infoPlist;
    expect(info).toEqual({
      ORZELLUnsignedCandidateSourceSHA: "a".repeat(40),
      ORZELLUnsignedCandidateAPIURL: "https://pilot.orzell.app/api",
    });
  });

  it("blocks simultaneous signed and unsigned mode", () => {
    approveUnsignedTarget();
    vi.stubEnv("ORZELL_SIGNED_IOS_CANDIDATE", "true");
    expect(() => resolve({ config })).toThrow(/exclusive/);
  });

  it("does not authorize a production API", () => {
    approveUnsignedTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_PRODUCTION_HOST", "orzell.app");
    vi.stubEnv("ORZELL_IOS_APPROVED_API_URL", "https://orzell.app/api");
    vi.stubEnv("EXPO_PUBLIC_API_URL", "https://orzell.app/api");
    expect(() => resolve({ config })).toThrow(/requires signed iOS/);
  });

  it("rejects an unapproved HTTPS target", () => {
    approveUnsignedTarget();
    vi.stubEnv("EXPO_PUBLIC_API_URL", "https://other.orzell.app/api");
    expect(() => resolve({ config })).toThrow(/approved isolated HTTPS/);
  });

  it("requires the full source and exact build identity", () => {
    approveUnsignedTarget();
    vi.stubEnv("ORZELL_IOS_APPROVED_SOURCE_SHA", "abcdef");
    expect(() => resolve({ config })).toThrow(/approved source SHA/);
    vi.stubEnv("ORZELL_IOS_APPROVED_SOURCE_SHA", "a".repeat(40));
    vi.stubEnv("ORZELL_IOS_APPROVED_BUILD_NUMBER", "1");
    expect(() => resolve({ config })).toThrow(/build number/);
  });
});
