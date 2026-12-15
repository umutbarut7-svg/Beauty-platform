import { useEffect, useState } from "react";
import { View } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";
export function Comparisons({
  title,
  rows,
}: {
  title: string;
  rows: { name: string; value: string; display?: string }[];
}) {
  const p = useOrzellPalette();
  if (!rows.length) return null;
  const max = rows.reduce(
    (a, r) => (BigInt(r.value) > a ? BigInt(r.value) : a),
    1n,
  );
  return (
    <View
      style={{
        padding: 16,
        gap: 12,
        backgroundColor: p.surface,
        borderWidth: 1,
        borderColor: p.border,
        borderRadius: 20,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: "700" }}>{title}</Text>
      {rows.map((r, i) => (
        <View key={i} style={{ gap: 6 }}>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              gap: 10,
              flexWrap: "wrap",
            }}
          >
            <Text>{r.name}</Text>
            <Text style={{ fontWeight: "700" }}>{r.display ?? r.value}</Text>
          </View>
          <View
            style={{
              height: 7,
              borderRadius: 8,
              backgroundColor: p.raised,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                backgroundColor: i === 1 ? "#bc826c" : p.lavender,
                height: 7,
                borderRadius: 8,
                width: `${Number((BigInt(r.value) * 10000n) / max) / 100}%`,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
export function useOpeningRead(read: () => Promise<void>) {
  const [start] = useState(() => read);
  const [state, setState] = useState<"loading" | "failed" | "done">("loading");
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(async () => {
      if (!live) return;
      try {
        await start();
        if (live) setState("done");
      } catch {
        if (live) setState("failed");
      }
    });
    return () => {
      live = false;
    };
  }, [start]);
  return state;
}
