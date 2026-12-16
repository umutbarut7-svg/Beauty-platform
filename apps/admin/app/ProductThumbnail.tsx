"use client";
import { useState } from "react";
import { b2bPicture } from "@beauty-platform/types";

export async function prepareThumbnail(file: File) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 8 * 1024 * 1024
  )
    throw new Error("8 MB veya daha küçük JPEG, PNG ya da WebP seçin.");
  const source = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 192 / Math.max(source.width, source.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Görsel işlenemedi.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.62, 0.42]) {
      const encoded = canvas.toDataURL("image/jpeg", quality);
      if (
        encoded.startsWith("data:image/jpeg;base64,") &&
        encoded.length <= 16384
      )
        return encoded.slice(23);
    }
    throw new Error("Görsel çok büyük. Başka bir fotoğraf seçin.");
  } finally {
    source.close();
  }
}

export function ProductThumbnail({
  data,
  name,
}: {
  data?: string | null;
  name: string;
}) {
  const [missing, setMissing] = useState("");
  const uri = b2bPicture(data);
  if (!uri || missing === uri) return null;
  return (
    <img
      alt={name}
      src={uri}
      onError={() => setMissing(uri)}
      loading="lazy"
      style={{
        width: "100%",
        maxHeight: 168,
        objectFit: "contain",
        borderRadius: 14,
      }}
    />
  );
}
