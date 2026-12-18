import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { URL } from "node:url";
import { expect, it } from "vitest";

it("binds unsigned preflight to a clean exact checkout and approved target", () => {
  const fixture = mkdtempSync(join(tmpdir(), "orzell-ios-preflight-"));
  try {
    for (const file of [
      "app.json",
      "app.config.js",
      "ios-unsigned-preflight.mjs",
    ])
      copyFileSync(new URL(file, import.meta.url), join(fixture, file));
    const git = (...args) =>
      execFileSync("git", ["-C", fixture, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    git("init");
    git("add", ".");
    git(
      "-c",
      "user.name=ORZELL Test",
      "-c",
      "user.email=fixture@example.invalid",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "-m",
      "Synthetic preflight fixture",
    );
    const source = git("rev-parse", "HEAD");
    const env = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(
          ([key]) =>
            !key.startsWith("ORZELL_") && !key.startsWith("EXPO_PUBLIC_"),
        ),
      ),
      ORZELL_UNSIGNED_IOS_CANDIDATE: "true",
      ORZELL_IOS_APPROVED_SOURCE_SHA: source,
      ORZELL_IOS_APPROVED_BUNDLE_ID: "com.orzell.app",
      ORZELL_IOS_APPROVED_TEAM_ID: "CDL78S6U9A",
      ORZELL_IOS_APPROVED_VERSION: "1.0.0",
      ORZELL_IOS_APPROVED_BUILD_NUMBER: "1242",
      ORZELL_IOS_APPROVED_API_URL: "https://pilot.orzell.app/api",
      EXPO_PUBLIC_API_URL: "https://pilot.orzell.app/api",
    };
    const run = (overrides = {}) =>
      spawnSync(
        process.execPath,
        [join(fixture, "ios-unsigned-preflight.mjs")],
        {
          env: { ...env, ...overrides },
          encoding: "utf8",
        },
      );
    const valid = run();
    expect(valid.status).toBe(0);
    expect(JSON.parse(valid.stdout)).toMatchObject({
      source,
      buildNumber: "1242",
      apiUrl: env.EXPO_PUBLIC_API_URL,
      nativeBuildVerified: false,
      physicalDeviceVerified: false,
    });
    expect(
      run({ ORZELL_IOS_APPROVED_SOURCE_SHA: "a".repeat(40) }).stderr,
    ).toMatch(/does not match the approved SHA/);
    expect(
      run({ EXPO_PUBLIC_API_URL: "https://other.orzell.app/api" }).stderr,
    ).toMatch(/approved isolated HTTPS/);
    expect(run({ ORZELL_SIGNED_IOS_CANDIDATE: "true" }).stderr).toMatch(
      /unsigned-only/,
    );
    writeFileSync(join(fixture, "unexpected.txt"), "source drift");
    expect(run().stderr).toMatch(/clean source checkout/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
