import { expect, it, vi } from "vitest";
import {
  CameraSettingsRequired,
  pickVisualPhoto,
  scopedVisualConsent,
  scopedVisualPhoto,
} from "../visual-photo-picker";
import type { ImagePickerResult, PermissionResponse } from "expo-image-picker";
const canceled: ImagePickerResult = { canceled: true, assets: null };
function fixture(granted: boolean, canAskAgain = true) {
  const permission = { granted, canAskAgain } as PermissionResponse;
  return {
    requestCameraPermissionsAsync: vi.fn().mockResolvedValue(permission),
    launchCameraAsync: vi.fn().mockResolvedValue(canceled),
    launchImageLibraryAsync: vi.fn().mockResolvedValue(canceled),
  };
}
it("requests camera permission only on native camera selection, and never captures when denied or stale", async () => {
  const denied = fixture(false, false);
  await expect(
    pickVisualPhoto(denied, "camera", "ios", () => true),
  ).rejects.toThrow(/Kamera izni kapalı/);
  expect(denied.launchCameraAsync).not.toHaveBeenCalled();
  expect(denied.launchImageLibraryAsync).not.toHaveBeenCalled();
  let current = true;
  const stale = fixture(true);
  stale.requestCameraPermissionsAsync.mockImplementation(async () => {
    current = false;
    return { granted: true };
  });
  expect(
    await pickVisualPhoto(stale, "camera", "ios", () => current),
  ).toBeNull();
  expect(stale.launchCameraAsync).not.toHaveBeenCalled();
});
it("camera and gallery use image-only, no EXIF or base64, and gallery never requests camera permission", async () => {
  const picker = fixture(true);
  expect(await pickVisualPhoto(picker, "camera", "ios", () => true)).toEqual(
    canceled,
  );
  expect(picker.launchCameraAsync).toHaveBeenCalledWith({
    mediaTypes: ["images"],
    base64: false,
    exif: false,
    quality: 0.8,
  });
  picker.requestCameraPermissionsAsync.mockClear();
  expect(await pickVisualPhoto(picker, "gallery", "ios", () => true)).toEqual(
    canceled,
  );
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  expect(picker.launchImageLibraryAsync).toHaveBeenCalledWith(
    expect.objectContaining({
      mediaTypes: ["images"],
      base64: false,
      exif: false,
    }),
  );
  await expect(
    pickVisualPhoto(picker, "camera", "web", () => true),
  ).rejects.toThrow(/web/);
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
});

it("accepts only a valid photo and consent from the selected area and exact reviewed policy", () => {
  const grant = { id: "consent-1", area: "NAIL", policyVersion: "nail-v1" };
  expect(scopedVisualConsent(grant, "NAIL", "nail-v1")).toBe(true);
  expect(scopedVisualConsent(grant, "HAIR", "nail-v1")).toBe(false);
  expect(scopedVisualConsent(grant, "NAIL", "nail-v2")).toBe(false);
  expect(
    scopedVisualConsent({ ...grant, id: "../bad" }, "NAIL", "nail-v1"),
  ).toBe(false);
  expect(scopedVisualPhoto(null, "SKIN")).toBe(false);
  expect(scopedVisualPhoto({ id: "photo-1", area: "SKIN" }, "NAIL")).toBe(
    false,
  );
});

it("offers settings only for blocked camera permission, never for a stale decision", async () => {
  const blocked = fixture(false, false);
  await expect(
    pickVisualPhoto(blocked, "camera", "ios", () => true),
  ).rejects.toBeInstanceOf(CameraSettingsRequired);
  const retryable = fixture(false, true);
  await expect(
    pickVisualPhoto(retryable, "camera", "ios", () => true),
  ).rejects.not.toBeInstanceOf(CameraSettingsRequired);
  const current = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
  await expect(
    pickVisualPhoto(blocked, "camera", "ios", current),
  ).resolves.toBeNull();
  expect(blocked.launchCameraAsync).not.toHaveBeenCalled();
  expect(retryable.launchCameraAsync).not.toHaveBeenCalled();
});
