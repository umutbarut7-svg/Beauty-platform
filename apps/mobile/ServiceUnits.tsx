import { Pressable, TextInput, View } from "react-native";
import { bookingBasket } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette, formatPrice } from "./ui";
export function ServiceUnits({
  service,
  value,
  busy,
  change,
}: {
  service: { name: string; price: string; currency: string };
  value: string;
  busy: boolean;
  change: (value: string) => void;
}) {
  const p = useOrzellPalette();
  const n = Number(value);
  function step(delta: number) {
    const disabled = busy || n + delta < 1 || n + delta > 999;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          service.name + (delta > 0 ? " adet artır" : " adet azalt")
        }
        disabled={disabled}
        accessibilityState={{ disabled }}
        onPress={() => change(String(n + delta))}
        style={{
          width: 44,
          height: 44,
          borderRadius: 14,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: p.raised,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <Text style={{ color: p.lavender, fontSize: 20 }}>
          {delta > 0 ? "+" : "−"}
        </Text>
      </Pressable>
    );
  }
  return (
    <View style={{ gap: 6, paddingVertical: 8 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        {step(-1)}
        <TextInput
          accessibilityLabel={service.name + " adedi"}
          editable={!busy}
          keyboardType="number-pad"
          value={value}
          selectTextOnFocus
          onChangeText={(s) => {
            if (/^\d{0,3}$/.test(s)) change(s.replace(/^0+/, ""));
          }}
          style={{
            width: 70,
            minHeight: 44,
            fontSize: 17,
            textAlign: "center",
            color: p.text,
            borderWidth: 1,
            borderColor: p.lavender,
            borderRadius: 12,
          }}
        />
        {step(1)}
        <Text style={{ fontSize: 13, color: p.muted }}>adet</Text>
      </View>
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: p.lavender, fontWeight: "600" }}
      >
        {n
          ? n +
            " × " +
            formatPrice(service.price, service.currency) +
            " = " +
            formatPrice(
              bookingBasket.serviceSubtotal(service.price, n),
              service.currency,
            )
          : "1 ile 999 arasında adet girin."}
      </Text>
    </View>
  );
}
