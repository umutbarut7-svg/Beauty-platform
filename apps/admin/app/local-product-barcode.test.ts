import { describe, expect, it, vi } from "vitest";
import { decodeBarcodePhoto } from "./local-product-barcode";
const file = new Blob(["synthetic"], { type: "image/jpeg" });

function fixture(value: unknown = "0123456789012") {
  const close = vi.fn();
  const detect = vi.fn().mockResolvedValue([{ rawValue: value }]);
  const bitmap = vi.fn().mockResolvedValue({ width: 500, height: 500, close });
  const detector = vi.fn().mockReturnValue({ detect });
  const supportedFormats = vi
    .fn()
    .mockResolvedValue(["qr_code", "ean_13", "ean_8"]);
  return { decoder: { supportedFormats, detector, bitmap }, close, detect };
}
describe("local browser barcode scanning", () => {
  it("allows only supported retail formats, preserves zeroes and releases the image", async () => {
    const { decoder, close, detect } = fixture();
    await expect(decodeBarcodePhoto(file, decoder, () => true)).resolves.toBe(
      "0123456789012",
    );
    expect(decoder.detector).toHaveBeenCalledWith(["ean_8", "ean_13"]);
    expect(detect).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
  it("refuses corrupted codes and ambiguous photos and releases the image", async () => {
    for (const value of ["https://example.com", "0123456789013", 96385074]) {
      const { decoder, close } = fixture(value);
      await expect(
        decodeBarcodePhoto(file, decoder, () => true),
      ).rejects.toThrow(/geçerli EAN/);
      expect(close).toHaveBeenCalledOnce();
    }
    const { decoder, close, detect } = fixture();
    detect.mockResolvedValue([
      { rawValue: "0123456789012" },
      { rawValue: "96385074" },
    ]);
    await expect(
      decodeBarcodePhoto(file, decoder, () => true),
    ).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });
  it("does not decode a hidden or disposed view, including a late bitmap", async () => {
    const { decoder, close, detect } = fixture();
    let current = true;
    decoder.bitmap.mockImplementation(async () => {
      current = false;
      return { width: 500, height: 500, close };
    });
    await expect(
      decodeBarcodePhoto(file, decoder, () => current),
    ).resolves.toBeUndefined();
    expect(detect).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });
  it("rejects unsupported file formats and excessive pixels, and hides decoder diagnostics", async () => {
    const { decoder, close, detect } = fixture();
    await expect(
      decodeBarcodePhoto(
        new Blob(["x"], { type: "image/svg+xml" }),
        decoder,
        () => true,
      ),
    ).rejects.toThrow(/JPEG/);
    expect(decoder.bitmap).not.toHaveBeenCalled();
    decoder.bitmap.mockResolvedValue({ width: 6000, height: 5000, close });
    await expect(decodeBarcodePhoto(file, decoder, () => true)).rejects.toThrow(
      /Kodu yazın/,
    );
    expect(detect).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
    decoder.bitmap.mockRejectedValue(new Error("private local path"));
    await expect(decodeBarcodePhoto(file, decoder, () => true)).rejects.toThrow(
      /Kodu yazın/,
    );
  });
});
