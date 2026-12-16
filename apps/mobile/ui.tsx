import {
  Text as NativeText,
  Platform,
  useColorScheme,
  type TextProps,
} from "react-native";

const palettes = {
  light: {
    background: "#f7f1e7",
    surface: "#fffcf6",
    raised: "#eee2f5",
    field: "#f5eadd",
    border: "#d5c4d2",
    text: "#282033",
    muted: "#65566b",
    primary: "#664081",
    lavender: "#634182",
  },
  dark: {
    background: "#06060d",
    surface: "#11101f",
    raised: "#231735",
    field: "#0f0d1b",
    border: "#3e3153",
    text: "#fcf9ff",
    muted: "#c6bfd8",
    primary: "#721bd1",
    lavender: "#d6afff",
  },
};

type OrzellPalette = (typeof palettes)["light"];

export function useOrzellColorScheme() {
  return useColorScheme() === "dark" ? "dark" : "light";
}

export function useOrzellPalette() {
  return palettes[useOrzellColorScheme()];
}

// StyleSheets are created once for each scheme, including on the web surface.
export function createThemedStyles<T>(build: (palette: OrzellPalette) => T) {
  const styles = { light: build(palettes.light), dark: build(palettes.dark) };
  return function useThemedStyles() {
    return styles[useOrzellColorScheme()];
  };
}

export function AppText({ style, ...props }: TextProps) {
  const palette = useOrzellPalette();
  return (
    <NativeText
      {...props}
      style={[
        {
          color: palette.text,
          fontSize: 15,
          letterSpacing: 0.05,
          fontFamily:
            Platform.OS === "web"
              ? '-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif'
              : Platform.OS === "ios"
                ? "System"
                : "sans-serif",
        },
        style,
      ]}
    />
  );
}

export * from "./presentation";
