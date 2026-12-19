import { View } from "react-native";
import { StudioIcon } from "./StudioIcon";
import { tenderArcs } from "./tender-arcs";
export function tenderColor(method: string | null) {
  return method === "CASH"
    ? "#c395ff"
    : method === "POS"
      ? "#9056f0"
      : method === "BANK_TRANSFER"
        ? "#55c4b9"
        : "#b5a9bb";
}
export function TenderRing({
  parts,
  center,
}: {
  parts: readonly { method: string | null; share: number }[];
  center: string;
}) {
  const arcs = tenderArcs(parts);
  if (!arcs.length) return null;
  const layer = {
    position: "absolute",
    width: 104,
    height: 104,
    borderRadius: 52,
    top: 0,
    left: 0,
  } as const;
  return (
    <View
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 104,
        height: 104,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {arcs.map(({ method, start, span }, index) => (
        <View
          key={index}
          style={[layer, { transform: [{ rotate: start + "deg" }] }]}
        >
          <View
            style={{
              position: "absolute",
              left: 52,
              width: 52,
              height: 104,
              overflow: "hidden",
            }}
          >
            <View
              style={[
                layer,
                { left: -52, transform: [{ rotate: span + "deg" }] },
              ]}
            >
              <View
                style={{
                  backgroundColor: tenderColor(method),
                  width: 52,
                  height: 104,
                  borderTopLeftRadius: 52,
                  borderBottomLeftRadius: 52,
                }}
              />
            </View>
          </View>
        </View>
      ))}
      <View
        style={{
          width: 78,
          height: 78,
          borderRadius: 39,
          backgroundColor: center,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <StudioIcon name="chart" color="#bb91f7" size={30} />
      </View>
    </View>
  );
}
