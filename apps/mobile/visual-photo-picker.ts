import type * as ImagePicker from "expo-image-picker";
import { PhotoPreparationError } from "./photo-upload";

export type VisualPhotoSource = "camera" | "gallery";
export class CameraSettingsRequired extends PhotoPreparationError {
  constructor() {
    super(
      "Kamera izni kapalı. Cihaz ayarlarından izin verin veya galeriden fotoğraf seçin.",
    );
  }
}

type Picker = Pick<
  typeof ImagePicker,
  | "launchCameraAsync"
  | "launchImageLibraryAsync"
  | "requestCameraPermissionsAsync"
>;
const options = {
  mediaTypes: ["images"],
  base64: false,
  exif: false,
  quality: 0.8,
} satisfies ImagePicker.ImagePickerOptions;

// Ask for camera access only when the person specifically chooses camera.
// Never request microphone access or launch a picker after readiness changes.
export async function pickVisualPhoto(
  picker: Picker,
  source: VisualPhotoSource,
  platform: string,
  current: () => boolean,
): Promise<ImagePicker.ImagePickerResult | null> {
  if (!current()) return null;
  if (source === "camera") {
    if (platform === "web")
      throw new PhotoPreparationError(
        "Kamera için iPhone veya Android uygulamasını kullanın; web'de galeriden fotoğraf seçin.",
      );
    const permission = await picker.requestCameraPermissionsAsync();
    if (!current()) return null;
    if (!permission.granted) {
      if (permission.canAskAgain === false) throw new CameraSettingsRequired();
      throw new PhotoPreparationError(
        "Kamera izni verilmedi. Galeriden fotoğraf seçebilir veya tekrar izin verebilirsiniz.",
      );
    }
    return picker.launchCameraAsync(options);
  }
  return picker.launchImageLibraryAsync({
    ...options,
    ...(platform !== "web"
      ? {
          shouldDownloadFromNetwork: true,
          preferredAssetRepresentationMode:
            "compatible" as ImagePicker.UIImagePickerPreferredAssetRepresentationMode,
        }
      : {}),
  });
}

type Area = "HAIR" | "SKIN" | "NAIL";
export function scopedVisualPhoto(
  value: unknown,
  area: Area,
): value is { id: string; area: Area } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    row.area === area &&
    typeof row.id === "string" &&
    /^[A-Za-z0-9_-]{1,64}$/.test(row.id)
  );
}
export function scopedVisualConsent(
  value: unknown,
  area: Area,
  policyVersion: string,
): value is { id: string; area: Area; policyVersion: string } {
  return (
    scopedVisualPhoto(value, area) &&
    (value as { policyVersion?: unknown }).policyVersion === policyVersion &&
    !!policyVersion.trim()
  );
}
