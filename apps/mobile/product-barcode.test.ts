import { expect, it, vi } from "vitest";
import type { ImagePickerResult, PermissionResponse } from "expo-image-picker";
import { captureProductBarcode, productBarcode } from "./product-barcode";

const image: ImagePickerResult = {
  canceled: false,
  assets: [{ uri: "file:///cache/photo.jpg", width: 100, height: 100 }],
};
const picker = (granted = true) => ({
  requestCameraPermissionsAsync: vi
    .fn()
    .mockResolvedValue({ granted, canAskAgain: false } as PermissionResponse),
  launchCameraAsync: vi.fn().mockResolvedValue(image),
});
it("accepts GTIN checksums and preserves a leading zero; rejects URLs and invalid codes", () => {
  expect(productBarcode("0123456789012")).toBe("0123456789012");
  expect(productBarcode("96385074")).toBe("96385074");
  expect(productBarcode("036000291452")).toBe("036000291452");
  for (const invalid of [
    "0123456789013",
    "00000000",
    "https://example.com",
    "1234",
    96385074,
  ])
    expect(productBarcode(invalid)).toBeUndefined();
});
it("decodes one captured image locally and discards it without exposing file data", async () => {
  const device = picker();
  const decode = vi.fn().mockResolvedValue("0123456789012");
  const discard = vi.fn();
  await expect(
    captureProductBarcode(device, decode, discard, () => true),
  ).resolves.toBe("0123456789012");
  expect(device.launchCameraAsync).toHaveBeenCalledWith({
    mediaTypes: ["images"],
    base64: false,
    exif: false,
    quality: 1,
  });
  expect(decode).toHaveBeenCalledWith("file:///cache/photo.jpg");
  expect(discard).toHaveBeenCalledOnce();
});
it("never launches camera on denied permission or stale session", async () => {
  const denied = picker(false);
  const decode = vi.fn(),
    discard = vi.fn();
  await expect(
    captureProductBarcode(denied, decode, discard, () => true),
  ).rejects.toThrow(/Kamera izni kapalı/);
  expect(denied.launchCameraAsync).not.toHaveBeenCalled();
  const stale = picker();
  let current = true;
  stale.requestCameraPermissionsAsync.mockImplementation(async () => {
    current = false;
    return { granted: true };
  });
  await expect(
    captureProductBarcode(stale, decode, discard, () => current),
  ).resolves.toBeUndefined();
  expect(stale.launchCameraAsync).not.toHaveBeenCalled();
});
it("releases a late capture without decoding and releases failed decoding", async () => {
  const device = picker();
  let current = true;
  device.launchCameraAsync.mockImplementation(async () => {
    current = false;
    return image;
  });
  const decode = vi.fn(),
    discard = vi.fn();
  await expect(
    captureProductBarcode(device, decode, discard, () => current),
  ).resolves.toBeUndefined();
  expect(decode).not.toHaveBeenCalled();
  expect(discard).toHaveBeenCalledOnce();
  const failed = picker();
  decode.mockRejectedValue(new Error("private file path"));
  await expect(
    captureProductBarcode(failed, decode, discard, () => true),
  ).rejects.toThrow(/Barkod okunamadı/);
  expect(discard).toHaveBeenCalledTimes(2);
});
