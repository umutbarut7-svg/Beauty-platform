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

export { scopedVisualPhoto, scopedVisualConsent } from "@beauty-platform/types";
