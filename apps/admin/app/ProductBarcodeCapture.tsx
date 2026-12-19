"use client";
import { useEffect, useRef, useState } from "react";
import {
  decodeBarcodePhoto,
  localBarcodeDecoder,
} from "./local-product-barcode";

export function ProductBarcodeCapture({
  busy,
  run,
  onCode,
}: {
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onCode: (code: string) => Promise<void>;
}) {
  const [supported, setSupported] = useState(false);
  const [notice, setNotice] = useState("");
  const epoch = useRef(0);
  useEffect(() => {
    setSupported(!!localBarcodeDecoder());
    function invalidate() {
      if (document.visibilityState !== "visible") epoch.current++;
    }
    document.addEventListener("visibilitychange", invalidate);
    return () => {
      epoch.current++;
      document.removeEventListener("visibilitychange", invalidate);
    };
  }, []);
  if (!supported) return null;
  return (
    <div>
      <label>
        Barkodu fotoğraftan oku
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="environment"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!file || busy) return;
            const decoder = localBarcodeDecoder();
            if (!decoder) return;
            const attempt = ++epoch.current;
            const current = () =>
              epoch.current === attempt &&
              document.visibilityState === "visible";
            void run(async () => {
              setNotice("");
              let code: string | undefined;
              try {
                code = await decodeBarcodePhoto(file, decoder, current);
              } catch (cause) {
                if (current())
                  setNotice(
                    cause instanceof Error
                      ? cause.message
                      : "Barkod okunamadı.",
                  );
                return;
              }
              if (code && current()) await onCode(code);
            });
          }}
        />
      </label>
      <p>Fotoğraf cihazda okunur; yüklenmez veya kaydedilmez.</p>
      {notice && <p role="alert">{notice}</p>}
    </div>
  );
}
