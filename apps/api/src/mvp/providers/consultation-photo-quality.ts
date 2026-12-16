import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";

// A coarse, deterministic technical screening, not visual AI or a clinical
// judgment. Reject tiny, nearly uniform or extremely over/underexposed frames.
// It intentionally does not classify faces, skin tone, hair, nails or health.
export async function requireConsultationPhotoQuality(jpeg: Buffer) {
  try {
    const image = sharp(jpeg, { limitInputPixels: 20_000_000 });
    const { width, height, format } = await image.metadata();
    if (format !== "jpeg" || !width || !height || Math.min(width, height) < 320)
      throw new Error("FrameSize");
    const sample = await image
      .resize({ width: 64, height: 64, fit: "fill" })
      .grayscale()
      .raw()
      .toBuffer();
    const mean = sample.reduce((sum, value) => sum + value, 0) / sample.length;
    const variance =
      sample.reduce((sum, value) => sum + (value - mean) ** 2, 0) /
      sample.length;
    if (!Number.isFinite(mean) || mean < 8 || mean > 247 || variance < 9)
      throw new Error("FrameExposure");
  } catch {
    throw new BadRequestException("PHOTO_QUALITY_INSUFFICIENT");
  }
}
