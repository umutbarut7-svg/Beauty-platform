import { useState } from "react";
import { Image, Pressable, View, Platform } from "react-native";
import { b2bPicture } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

export function ProductPicture({
  value,
  size = 68,
}: {
  value?: string | null;
  size?: number;
}) {
  const p = useOrzellPalette();
  const uri = b2bPicture(value);
  const [failed, fail] = useState<string>();
  return (
    <View
      style={{
        width: size,
        height: size,
        backgroundColor: p.raised,
        borderRadius: 14,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      {uri && failed !== uri ? (
        <Image
          source={{ uri }}
          resizeMode="contain"
          accessible={false}
          onError={() => fail(uri)}
          style={{ width: size, height: size }}
        />
      ) : (
        <StudioIcon name="inventory" size={22} />
      )}
    </View>
  );
}
export function ProductPictureEditor({
  value,
  busy,
  run,
  save,
}: {
  value?: string | null;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
  save: (data: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string>();
  const p = useOrzellPalette();
  async function choose() {
    const picker = await import("expo-image-picker");
    const result = await picker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      exif: false,
      base64: false,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (
      !asset ||
      !asset.width ||
      !asset.height ||
      asset.width * asset.height > 64000000
    )
      throw new Error("Ürün görseli okunamadı.");
    const { ImageManipulator, SaveFormat } =
      await import("expo-image-manipulator");
    const ctx = ImageManipulator.manipulate(asset.uri);
    try {
      const ratio = Math.min(1, 192 / Math.max(asset.width, asset.height));
      ctx.resize({
        width: Math.max(1, Math.round(asset.width * ratio)),
        height: Math.max(1, Math.round(asset.height * ratio)),
      });
      const image = await ctx.renderAsync();
      try {
        const output = await image.saveAsync({
          base64: true,
          format: SaveFormat.JPEG,
          compress: 0.65,
        });
        try {
          if (!output.base64 || output.base64.length > 48000)
            throw new Error("Daha küçük bir ürün fotoğrafı seçin.");
          setDraft(output.base64);
        } finally {
          if (
            Platform.OS !== "web" &&
            output.uri !== asset.uri &&
            output.uri.startsWith("file:")
          ) {
            const { File } = await import("expo-file-system");
            const file = new File(output.uri);
            if (file.exists) file.delete();
          }
        }
      } finally {
        image.release();
      }
    } finally {
      ctx.release();
    }
  }
  const action = (label: string, fn: () => Promise<void>) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={() => void run(fn)}
      style={{ minHeight: 44, justifyContent: "center" }}
    >
      <Text style={{ fontWeight: "600", color: p.lavender }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ gap: 6 }}>
      <Text>Müşteri vitrini · ürün fotoğrafı</Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {draft ? (
          <Image
            source={{ uri: "data:image/jpeg;base64," + draft }}
            style={{ width: 72, height: 72, borderRadius: 12 }}
          />
        ) : (
          <ProductPicture value={value} />
        )}
        <View style={{ flex: 1 }}>
          {draft ? (
            <>
              {action("Vitrin için kaydet", async () => {
                await save(draft);
                setDraft(undefined);
              })}
              {action("Vazgeç", async () => setDraft(undefined))}
            </>
          ) : (
            <>
              {action("Galeriden seç", choose)}
              {value ? action("Fotoğrafı kaldır", async () => save("")) : null}
            </>
          )}
        </View>
      </View>
      {draft && (
        <Text style={{ color: p.muted }}>
          Ürün yayındaysa fotoğraf müşterilere görünür. Yalnız yayın iznin olan
          görselleri kaydet.
        </Text>
      )}
    </View>
  );
}
