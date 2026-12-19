import { Pressable } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";
export function ActionButton({
  title,
  accessibilityLabel,
  disabled = false,
  onPress,
}: {
  title: string;
  accessibilityLabel?: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const palette = useOrzellPalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48,
        justifyContent: "center",
        padding: 12,
        borderRadius: 12,
        backgroundColor: pressed ? palette.raised : palette.surface,
        borderColor: pressed ? palette.lavender : palette.border,
        borderWidth: 1,
        opacity: disabled ? 0.55 : pressed ? 0.78 : 1,
      })}
    >
      <Text
        style={{
          fontWeight: "600",
          fontSize: 14,
          textAlign: "center",
          color: palette.lavender,
        }}
      >
        {title}
      </Text>
    </Pressable>
  );
}
