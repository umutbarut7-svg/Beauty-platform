import type * as ImagePicker from "expo-image-picker";

type Picker = Pick<
  typeof ImagePicker,
  "requestCameraPermissionsAsync" | "launchCameraAsync"
>;

export function productBarcode(value: unknown): string | undefined {
  if (
    typeof value !== "string" ||
    !/^(?:\d{8}|\d{12}|\d{13})$/.test(value) ||
    /^0+$/.test(value)
  )
    return undefined;
  const digits = [...value].map(Number);
  const expected = digits.pop()!;
  const sum = digits
    .reverse()
    .reduce(
      (total, digit, index) => total + digit * (index % 2 === 0 ? 3 : 1),
      0,
    );
  return (10 - (sum % 10)) % 10 === expected ? value : undefined;
}

// A dedicated camera capture only; no gallery read, provider or upload. Always
// release the temporary capture, including a canceled session after permission.
export async function captureProductBarcode(
  picker: Picker,
  decode: (uri: string) => Promise<unknown>,
  discard: (uri: string) => void,
  current: () => boolean,
): Promise<string | undefined> {
  if (!current()) return undefined;
  const permission = await picker.requestCameraPermissionsAsync();
  if (!current()) return undefined;
  if (!permission.granted)
    throw new Error(
      permission.canAskAgain === false
        ? "Kamera izni kapalı. Cihaz ayarlarından izin ver veya ürün kodunu yaz."
        : "Kamera izni verilmedi. Ürün kodunu elle girebilirsin.",
    );
  const result = await picker.launchCameraAsync({
    mediaTypes: ["images"],
    base64: false,
    exif: false,
    quality: 1,
  });
  if (result.canceled) return undefined;
  try {
    if (!current()) return undefined;
    const asset = result.assets[0];
    if (result.assets.length !== 1 || !asset?.uri?.startsWith("file:"))
      throw new Error("Barkod fotoğrafı okunamadı.");
    let code: string | undefined;
    try {
      code = productBarcode(await decode(asset.uri));
    } catch {
      // Do not expose local image file paths or native error details.
      throw new Error(
        "Barkod okunamadı. Tek barkodla tekrar dene veya kodu yaz.",
      );
    }
    if (!current()) return undefined;
    if (!code)
      throw new Error(
        "Geçerli EAN veya UPC barkodu bulunamadı. Kodu elle girebilirsin.",
      );
    return code;
  } finally {
    for (const asset of result.assets) discard(asset.uri);
  }
}
