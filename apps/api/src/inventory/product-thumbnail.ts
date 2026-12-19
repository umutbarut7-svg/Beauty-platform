import { BadRequestException } from "@nestjs/common";
import sharp from "sharp";

// Empty string explicitly removes a picture. Missing fields leave it untouched.
export async function productThumbnail(input: string): Promise<string> {
  if (input === "") return "";
  try {
    if (
      typeof input !== "string" ||
      input.length > 48000 ||
      !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(input)
    )
      throw new Error();
    const source = Buffer.from(input, "base64");
    if (source.toString("base64") !== input) throw new Error();
    // Decode only bounded JPEGs, strip metadata and never fetch a supplier URL.
    const image = sharp(source, {
      limitInputPixels: 512 * 512,
      failOn: "warning",
    });
    const meta = await image.metadata();
    if (meta.format !== "jpeg" || meta.width > 512 || meta.height > 512)
      throw new Error();
    const output = await image
      .rotate()
      .resize(192, 192, { fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 76 })
      .toBuffer();
    if (output.length > 12288) throw new Error();
    return output.toString("base64");
  } catch {
    throw new BadRequestException("Invalid or oversized B2B product photo");
  }
}
