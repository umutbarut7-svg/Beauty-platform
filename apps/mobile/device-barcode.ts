// The native decoder is an iOS-only capability. Web and other platforms
// retain manual product codes without claiming physical scanner acceptance.
export const deviceBarcodeDecoder:
  ((uri: string) => Promise<unknown>) | undefined = undefined;
