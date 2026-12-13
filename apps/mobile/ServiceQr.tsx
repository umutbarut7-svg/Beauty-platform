import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { toQR } from "toqr";
import { AppText as Text } from "./ui";

export function ServiceQr({ url }: { url: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.control}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
      >
        <Text>{expanded ? "QR kodunu gizle" : "QR kodunu göster"}</Text>
      </Pressable>
      {expanded && <QrPattern url={url} />}
    </View>
  );
}

function QrPattern({ url }: { url: string }) {
  const modules = toQR(url);
  const width = Math.sqrt(modules.length);
  const moduleSize = Math.floor(224 / (width + 8));
  const rows = Array.from({ length: width }, (_, row) => {
    const runs: { start: number; length: number }[] = [];
    for (let column = 0; column < width; column += 1) {
      if (!modules[row * width + column]) continue;
      const previous = runs[runs.length - 1];
      if (previous && previous.start + previous.length === column) {
        previous.length += 1;
      } else {
        runs.push({ start: column, length: 1 });
      }
    }
    return runs;
  });
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Hizmet bağlantısının QR kodu"
      style={[styles.canvas, { padding: moduleSize * 4 }]}
    >
      {rows.map((runs, row) => (
        <View
          key={row}
          style={{ height: moduleSize, width: width * moduleSize }}
        >
          {runs.map(({ start, length }) => (
            <View
              key={start}
              style={[
                styles.dark,
                {
                  left: start * moduleSize,
                  width: length * moduleSize,
                  height: moduleSize,
                },
              ]}
            />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  control: { gap: 8, alignItems: "flex-start" },
  canvas: { backgroundColor: "#fff", alignSelf: "center" },
  dark: { position: "absolute", top: 0, backgroundColor: "#000" },
});
