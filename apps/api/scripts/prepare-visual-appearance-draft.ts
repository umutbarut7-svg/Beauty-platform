// Run only in the authorized private non-personal reference workspace. This
// command creates an owner-only, unapproved draft, not an active release.
import { resolve } from "node:path";
import { prepareVisualAppearanceDraft } from "../src/mvp/providers/visual-reference-preflight.js";

const [area, directory, ...extra] = process.argv.slice(2);
function fail() {
  console.error(
    "Appearance draft rejected. Verify separate rights, privacy and source evidence locally.",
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
  prepareVisualAppearanceDraft({
    area,
    directory,
    repository: resolve(__dirname, "../../.."),
  }).then((result) => console.log(JSON.stringify(result)), fail);
}
