import { View } from "react-native";
import {
  visualFindingFields,
  type VisualFindings,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";

const limits = {
  HAIR: "İşlem geçmişi ve saç dayanıklılığı yalnızca görüntüden doğrulanamaz.",
  SKIN: "Gerçek nem düzeyi görüntüden ölçülmez. Kozmetik görünüm tıbbi tanı değildir.",
  NAIL: "Tırnağın mekanik dayanıklılığı görüntüden ölçülmez. Kozmetik görünüm tıbbi tanı değildir.",
};
export function VisualFindingsCard({ findings }: { findings: VisualFindings }) {
  const p = useOrzellPalette();
  return (
    <View
      style={{
        gap: 10,
        backgroundColor: p.surface,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: p.border,
        padding: 14,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="passport" size={18} />
        <Text accessibilityRole="header" style={{ fontWeight: "700" }}>
          Alan bazlı görsel bulgular
        </Text>
      </View>
      <Text>AI ön değerlendirmesi • Uzman onayı değildir.</Text>
      <View style={{ gap: 7 }}>
        {Object.entries(visualFindingFields(findings.area)).map(
          ([key, field]) => {
            const code = findings.values[key]!;
            return (
              <View
                key={key}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  paddingVertical: 10,
                  borderBottomWidth: 1,
                  borderColor: p.border,
                }}
              >
                <Text style={{ flex: 1, fontWeight: "600" }}>
                  {field.label}
                </Text>
                <Text
                  style={{
                    flex: 1,
                    textAlign: "right",
                    color: code === "UNKNOWN" ? p.muted : p.lavender,
                  }}
                >
                  {field.values[code]}
                </Text>
              </View>
            );
          },
        )}
      </View>
      <Text style={{ color: p.muted }}>
        {limits[findings.area]} Görselde belirgin olmayan bir bulgu, kesin
        olarak bulunmadığı anlamına gelmez.
      </Text>
    </View>
  );
}
