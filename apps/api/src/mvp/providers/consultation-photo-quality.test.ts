import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { requireConsultationPhotoQuality } from "./consultation-photo-quality.js";

const SIDE = 384;
function frame(pixel: (x: number, y: number) => number, side = SIDE) {
  const bytes = Buffer.alloc(side * side);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) bytes[y * side + x] = pixel(x, y);
  }
  return sharp(bytes, { raw: { width: side, height: side, channels: 1 } })
    .jpeg({ quality: 90 })
    .toBuffer();
}

describe("consultation photo technical detail preflight", () => {
  it("rejects a near-detail-free gradient despite substantial brightness variation", async () => {
    const photo = await frame((x) => 35 + Math.round((x * 170) / SIDE));
    await expect(requireConsultationPhotoQuality(photo)).rejects.toThrow(
      "PHOTO_QUALITY_INSUFFICIENT",
    );
  });

  it("screens severe defocus without rejecting the corresponding sharp frame", async () => {
    const sharpFrame = await frame((x) => (x < SIDE / 2 ? 45 : 200));
    const blurredFrame = await sharp(sharpFrame).blur(25).jpeg().toBuffer();
    await expect(
      requireConsultationPhotoQuality(sharpFrame),
    ).resolves.toBeUndefined();
    await expect(requireConsultationPhotoQuality(blurredFrame)).rejects.toThrow(
      "PHOTO_QUALITY_INSUFFICIENT",
    );
  });

  it.each([24, 118, 208])(
    "accepts a mostly smooth frame with local detail at brightness %i",
    async (brightness) => {
      // Local edge structure is enough; do not require global high contrast
      // or treat different luminance levels as different beauty qualities.
      const photo = await frame((x, y) =>
        x > 130 && x < 250 && y > 130 && y < 250
          ? brightness + (Math.floor(x / 12) % 2 ? 25 : 0)
          : brightness,
      );
      await expect(
        requireConsultationPhotoQuality(photo),
      ).resolves.toBeUndefined();
    },
  );

  it("preserves the minimum size limit even when the frame contains edges", async () => {
    const photo = await frame((x) => (x < 80 ? 25 : 200), 160);
    await expect(requireConsultationPhotoQuality(photo)).rejects.toThrow(
      "PHOTO_QUALITY_INSUFFICIENT",
    );
  });

  it.each([1, 254])(
    "rejects extreme exposure (%i) regardless of dimensions",
    async (value) => {
      const photo = await frame(() => value);
      await expect(requireConsultationPhotoQuality(photo)).rejects.toThrow(
        "PHOTO_QUALITY_INSUFFICIENT",
      );
    },
  );
});
