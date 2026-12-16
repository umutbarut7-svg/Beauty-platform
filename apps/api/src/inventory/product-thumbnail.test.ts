import { it, expect } from "vitest";
import sharp from "sharp";
import { productThumbnail } from "./product-thumbnail.js";

it("resizes supplier JPEGs without retaining source metadata", async () => {
  const input = await sharp({
    create: { width: 320, height: 240, channels: 3, background: "purple" },
  })
    .withMetadata()
    .jpeg()
    .toBuffer();
  const data = await productThumbnail(input.toString("base64"));
  expect(data.length).toBeLessThanOrEqual(16384);
  const meta = await sharp(Buffer.from(data, "base64")).metadata();
  expect(meta).toMatchObject({ width: 192, height: 144, format: "jpeg" });
  expect(meta.exif).toBeUndefined();
});
it("supports explicit removal, refuses URLs, malformed files and excessive dimensions", async () => {
  expect(await productThumbnail("")).toBe("");
  const wide = await sharp({
    create: { width: 514, height: 40, channels: 3, background: "white" },
  })
    .jpeg()
    .toBuffer();
  for (const value of [
    "https://example.org/x",
    "/9j/AAAA",
    wide.toString("base64"),
  ])
    await expect(productThumbnail(value)).rejects.toThrow("Invalid");
});
