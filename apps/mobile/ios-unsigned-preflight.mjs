import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const directory = fileURLToPath(new URL(".", import.meta.url));
const requireConfig = createRequire(import.meta.url);

function git(...args) {
  return execFileSync("git", ["-C", directory, ...args], {
    encoding: "utf8",
  }).trim();
}

// Offline configuration preflight: not a native build or signing operation.
if (
  process.env.ORZELL_UNSIGNED_IOS_CANDIDATE !== "true" ||
  process.env.ORZELL_SIGNED_IOS_CANDIDATE === "true"
)
  throw new Error("Explicit unsigned-only iOS candidate mode is required.");

const source = git("rev-parse", "HEAD");
if (source !== process.env.ORZELL_IOS_APPROVED_SOURCE_SHA)
  throw new Error("Checked-out iOS source does not match the approved SHA.");
if (git("status", "--porcelain", "--untracked-files=normal"))
  throw new Error("iOS candidate requires a clean source checkout.");

const { expo } = JSON.parse(
  readFileSync(new URL("./app.json", import.meta.url), "utf8"),
);
const resolve = requireConfig("./app.config.js");
const resolved = resolve({ config: expo });
const info = resolved.ios.infoPlist;
if (
  info.ORZELLUnsignedCandidateSourceSHA !== source ||
  info.ORZELLUnsignedCandidateAPIURL !== process.env.EXPO_PUBLIC_API_URL ||
  "ORZELLApprovedSourceSHA" in info ||
  "ORZELLApprovedAPIURL" in info
)
  throw new Error("Unsigned iOS candidate metadata mismatch.");

process.stdout.write(
  JSON.stringify(
    {
      scope: "unsigned configuration preflight only",
      source,
      bundleIdentifier: resolved.ios.bundleIdentifier,
      version: resolved.version,
      buildNumber: resolved.ios.buildNumber,
      apiUrl: info.ORZELLUnsignedCandidateAPIURL,
      nativeBuildVerified: false,
      physicalDeviceVerified: false,
    },
    null,
    2,
  ) + "\n",
);
