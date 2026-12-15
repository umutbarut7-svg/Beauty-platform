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
    surface: "#101122",
    raised: "#221939",
    field: "#0b0c19",
    border: "#393052",
    text: "#faf8ff",
    muted: "#c1bbd6",
    primary: "#7124cf",
    lavender: "#d1a4ff",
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
          fontFamily:
            Platform.OS === "web"
              ? "system-ui"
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
