import sharp from "sharp";
import type { VisualArea } from "@beauty-platform/types";

// Coarse, position-independent cosmetic appearance only. No landmarks,
// faces, identity embeddings, health metrics or stored customer features.
export const APPEARANCE_ALGORITHM = "COARSE_CONTRAST_HUE_V1";
export const APPEARANCE_NOTICE =
  "Fotoğrafınızın kimlik belirlemeyen görünüm özellikleri, izinli kozmetik referanslarla yerel olarak karşılaştırılabilir.";
const SIDE = 64;
const CONTRAST_COUNT = 2 * SIDE * (SIDE - 1);
const COLOR_COUNT = SIDE * SIDE;

export function validAppearanceDescriptor(
  area: VisualArea,
  value: unknown,
): value is number[] {
  if (
    !Array.isArray(value) ||
    value.length !== (area === "SKIN" ? 8 : 15) ||
    value.some((n) => !Number.isSafeInteger(n) || n < 0 || n > CONTRAST_COUNT)
  )
    return false;
  return (
    value.slice(0, 8).reduce((a, b) => a + b, 0) === CONTRAST_COUNT &&
    (area === "SKIN" ||
      value.slice(8).reduce((a, b) => a + b, 0) === COLOR_COUNT)
  );
}

export async function appearanceDescriptor(area: VisualArea, bytes: Buffer) {
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) return undefined;
  try {
    const input = sharp(bytes, {
      limitInputPixels: 20_000_000,
      animated: false,
      failOn: "warning",
    });
    const meta = await input.metadata();
    if (
      !["jpeg", "png"].includes(meta.format ?? "") ||
      (meta.pages ?? 1) !== 1 ||
      !meta.width ||
      !meta.height ||
      Math.min(meta.width, meta.height) < SIDE ||
      meta.hasAlpha ||
      meta.exif ||
      meta.iptc ||
      meta.xmp ||
      meta.comments?.length
    )
      return undefined;
    const { data, info } = await input
      .toColourspace("srgb")
      .resize(SIDE, SIDE, { fit: "fill" })
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== 3 || data.length !== COLOR_COUNT * 3)
      return undefined;
    const descriptor: number[] = Array(area === "SKIN" ? 8 : 15).fill(0);
    const luminance = new Uint8Array(COLOR_COUNT);
    let sum = 0;
    for (let i = 0; i < COLOR_COUNT; i++) {
      const r = data[3 * i]!,
        g = data[3 * i + 1]!,
        b = data[3 * i + 2]!;
      const grey = Math.round((299 * r + 587 * g + 114 * b) / 1000);
      luminance[i] = grey;
      sum += grey;
      // Skin tone is intentionally not a similarity feature.
      if (area !== "SKIN") {
        const max = Math.max(r, g, b),
          min = Math.min(r, g, b);
        const delta = max - min;
        const hue =
          delta < 16
            ? 6
            : Math.floor(
                ((max === r
                  ? (g - b) / delta
                  : max === g
                    ? 2 + (b - r) / delta
                    : 4 + (r - g) / delta) +
                  6) %
                  6,
              );
        descriptor[8 + hue]!++;
      }
    }
    for (let y = 0; y < SIDE; y++)
      for (let x = 0; x < SIDE; x++) {
        const i = y * SIDE + x;
        for (const j of [x ? i - 1 : -1, y ? i - SIDE : -1]) {
          if (j >= 0)
            descriptor[
              Math.min(
                7,
                Math.floor(Math.abs(luminance[i]! - luminance[j]!) / 8),
              )
            ]!++;
        }
      }
    // Uninformative/exposure extremes mean abstention, not a fabricated result.
    if (
      sum / COLOR_COUNT < 16 ||
      sum / COLOR_COUNT > 239 ||
      descriptor[0]! > CONTRAST_COUNT * 0.99
    )
      return undefined;
    return descriptor;
  } catch {
    return undefined;
  }
}

export function appearanceDistance(
  area: VisualArea,
  a: readonly number[],
  b: readonly number[],
) {
  const contrast =
    a.slice(0, 8).reduce((sum, n, i) => sum + Math.abs(n - b[i]!), 0) /
    (2 * CONTRAST_COUNT);
  if (area === "SKIN") return contrast;
  const hue =
    a.slice(8).reduce((sum, n, i) => sum + Math.abs(n - b[i + 8]!), 0) /
    (2 * COLOR_COUNT);
  // Internal retrieval distance, not a customer-facing similarity percentage.
  return (contrast + hue) / 2;
}
