import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";

const SAMPLE_SIDE = 64;

// Screen for gross loss of spatial detail, including a completely defocused
// gradient that still has substantial luminance variance. A small number of
// local edges is sufficient: smooth skin, dark hair and low-texture nails
// must not be judged by their colour or by a clinical/beauty score.
function hasSpatialDetail(sample: Buffer) {
  if (sample.length !== SAMPLE_SIDE * SAMPLE_SIDE) return false;
  let edges = 0;
  for (let y = 1; y < SAMPLE_SIDE - 1; y++) {
    for (let x = 1; x < SAMPLE_SIDE - 1; x++) {
      const i = y * SAMPLE_SIDE + x;
      const centre = sample[i]!;
      const curvature = Math.max(
        Math.abs(2 * centre - sample[i - 1]! - sample[i + 1]!),
        Math.abs(
          2 * centre - sample[i - SAMPLE_SIDE]! - sample[i + SAMPLE_SIDE]!,
        ),
      );
      if (curvature >= 8 && ++edges >= 8) return true;
    }
  }
  return false;
}

// A coarse, deterministic technical screening, not visual AI or a clinical
// judgment. Reject tiny, nearly uniform, extremely over/underexposed or
// nearly detail-free frames. It cannot certify sharpness or subject framing;
// live provider acceptance must calibrate quality across all three areas.
export async function requireConsultationPhotoQuality(jpeg: Buffer) {
  try {
    const image = sharp(jpeg, { limitInputPixels: 20_000_000 });
    const { width, height, format } = await image.metadata();
    if (format !== "jpeg" || !width || !height || Math.min(width, height) < 320)
      throw new Error("FrameSize");
    const sample = await image
      .resize({ width: SAMPLE_SIDE, height: SAMPLE_SIDE, fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer();
    const mean = sample.reduce((sum, value) => sum + value, 0) / sample.length;
    const variance =
      sample.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      sample.length;
    if (!Number.isFinite(mean) || mean < 8 || mean > 247 || variance < 9)
      throw new Error("FrameExposure");
    if (!hasSpatialDetail(sample)) throw new Error("FrameDetail");
  } catch {
    throw new BadRequestException("PHOTO_QUALITY_INSUFFICIENT");
  }
}
