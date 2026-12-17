// From apps/api with a separately authorized, local, de-identified corpus:
// node --import tsx scripts/measure-consultation-frames.ts < /private/frames.ndjson
// Each line contains area (HAIR/SKIN/NAIL), source (CAMERA/GALLERY),
// expected (ACCEPT/REJECT), mime (image/jpeg or image/png), base64.
// Never commit input. Missing denominators are null. No threshold is adjusted.
import { measureConsultationFrames } from "../src/mvp/providers/consultation-calibration.js";

measureConsultationFrames(process.stdin).then(
  (result) => console.log(JSON.stringify(result)),
  () => {
    console.error("Calibration aborted. Check local labels and image data.");
    process.exitCode = 1;
  },
);
