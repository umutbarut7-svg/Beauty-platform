import { File, Paths } from "expo-file-system";
import { captureProductBarcode } from "./product-barcode";

export async function captureLocalProductBarcode(
  decode: (uri: string) => Promise<unknown>,
  current: () => boolean,
) {
  const picker = await import("expo-image-picker");
  return captureProductBarcode(
    picker,
    decode,
    (uri) => {
      // Discard only the camera's temporary cache file, not unrelated files.
      try {
        const prefix = Paths.cache.uri.replace(/\/$/, "") + "/";
        if (
          uri.startsWith(prefix) &&
          !/(?:\.\.|%2e|%2f|%5c)/i.test(uri.slice(prefix.length))
        ) {
          const file = new File(uri);
          if (file.exists) file.delete();
        }
      } catch {
        /* Temporary cache retention is handled by the OS. */
      }
    },
    current,
  );
}
