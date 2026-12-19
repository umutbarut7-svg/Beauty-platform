// Only the independent reviewer runs this in a private, non-personal holdout
// workspace. No data is uploaded, approved, activated or sent to a provider.
import { resolve } from "node:path";
import { buildVisualValidationIndex } from "../src/mvp/providers/visual-reference-preflight.js";

const [area, directory, referenceDirectory, ...extra] = process.argv.slice(2);
function fail() {
  console.error(
    "Visual validation index rejected. Verify private paths, permissions and hashes locally.",
  );
  process.exitCode = 1;
}
if (
  (area !== "HAIR" && area !== "SKIN" && area !== "NAIL") ||
  !directory ||
  !referenceDirectory ||
  extra.length
) {
  fail();
} else {
  buildVisualValidationIndex({
    area,
    directory,
    referenceDirectory,
    repository: resolve(__dirname, "../../.."),
  }).then((result) => console.log(JSON.stringify(result)), fail);
}
