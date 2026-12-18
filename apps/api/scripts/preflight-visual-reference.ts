// Run from apps/api with an independently authorized private fixture folder.
// This command never creates or approves a DB release or invokes a provider.
import { resolve } from "node:path";
import { preflightVisualReferenceBundle } from "../src/mvp/providers/visual-reference-preflight.js";

const [area, directory, ...extra] = process.argv.slice(2);
function fail() {
  console.error(
    "Visual reference preflight rejected. Check private bundle, permissions and hashes locally.",
  );
  process.exitCode = 1;
}
if (
  (area !== "HAIR" && area !== "SKIN" && area !== "NAIL") ||
  !directory ||
  extra.length
) {
  fail();
} else {
  preflightVisualReferenceBundle({
    area,
    directory,
    requireDecodedPixelIndex: true,
    repository: resolve(__dirname, "../../.."),
  }).then((result) => console.log(JSON.stringify(result)), fail);
}
