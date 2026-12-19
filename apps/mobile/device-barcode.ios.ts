import { requireOptionalNativeModule } from "expo";

const native = requireOptionalNativeModule<{
  scanProductBarcode?: (uri: string) => Promise<string | null>;
}>("OrzellPhoto");

export const deviceBarcodeDecoder =
  typeof native?.scanProductBarcode === "function"
    ? (uri: string) => native.scanProductBarcode!(uri)
    : undefined;
