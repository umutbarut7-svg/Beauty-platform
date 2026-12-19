import { retailBarcode } from "@beauty-platform/types";

const formats = ["ean_8", "ean_13", "upc_a"];
type Image = Pick<ImageBitmap, "width" | "height" | "close">;
type Detector = { detect: (image: Image) => Promise<{ rawValue: unknown }[]> };
type NativeDetector = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats: () => Promise<string[]>;
};
type Decoder = {
  supportedFormats: () => Promise<string[]>;
  detector: (formats: string[]) => Detector;
  bitmap: (file: Blob) => Promise<Image>;
};

export function localBarcodeDecoder(): Decoder | undefined {
  const native = (
    globalThis as typeof globalThis & {
      BarcodeDetector?: NativeDetector;
    }
  ).BarcodeDetector;
  if (
    typeof native !== "function" ||
    typeof native.getSupportedFormats !== "function" ||
    typeof globalThis.createImageBitmap !== "function"
  )
    return undefined;
  return {
    supportedFormats: () => native.getSupportedFormats(),
    detector: (formats) => new native({ formats }),
    bitmap: (file) => globalThis.createImageBitmap(file),
  };
}

/** No upload, object URL, file storage or third-party decoder. Never return
 * a code after the actor's view is closed or choose between multiple labels. */
export async function decodeBarcodePhoto(
  file: Blob,
  decoder: Decoder,
  current: () => boolean,
): Promise<string | undefined> {
  if (!current()) return undefined;
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size === 0 ||
    file.size > 12 * 1024 * 1024
  )
    throw new Error(
      "12 MB veya daha küçük JPEG, PNG ya da WebP barkod fotoğrafı seçin.",
    );
  let image: Image | undefined;
  try {
    const supported = await decoder.supportedFormats();
    if (!current()) return undefined;
    const available = formats.filter((format) => supported.includes(format));
    if (!available.length) throw new Error("unsupported");
    const detector = decoder.detector(available);
    image = await decoder.bitmap(file);
    if (!current()) return undefined;
    if (
      !Number.isSafeInteger(image.width) ||
      !Number.isSafeInteger(image.height) ||
      image.width <= 0 ||
      image.height <= 0 ||
      image.width * image.height > 24_000_000
    )
      throw new Error("dimensions");
    const result = await detector.detect(image);
    if (!current()) return undefined;
    const code =
      Array.isArray(result) && result.length === 1
        ? retailBarcode(result[0]?.rawValue)
        : undefined;
    if (!code) throw new Error("not found");
    return code;
  } catch {
    if (!current()) return undefined;
    throw new Error(
      "Tek bir geçerli EAN/UPC barkodu okunamadı. Kodu yazın veya USB barkod okuyucuyu kullanın.",
    );
  } finally {
    try {
      image?.close();
    } catch {
      /* No retained image handle. */
    }
  }
}
