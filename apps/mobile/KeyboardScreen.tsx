import { useSyncExternalStore, type PropsWithChildren } from "react";
import {
  AppState,
  View,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  StatusBar,
  StyleSheet,
} from "react-native";
import { createThemedStyles } from "./ui";

function subscribeVisibility(update: () => void) {
  if (Platform.OS !== "ios") return () => {};
  const listener = AppState.addEventListener("change", update);
  return () => listener.remove();
}
function isCovered() {
  return Platform.OS === "ios" && AppState.currentState !== "active";
}

export function KeyboardScreen({ children }: PropsWithChildren) {
  const styles = useStyles();
  // Keep drafts mounted across permission sheets and native camera handoff.
  // A JS visibility change alone cannot guarantee OS snapshot protection.
  const covered = useSyncExternalStore(
    subscribeVisibility,
    isCovered,
    () => false,
  );
  return (
    <SafeAreaView style={styles.screen}>
      <KeyboardAvoidingView
        style={styles.content}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        enabled={Platform.OS !== "web"}
      >
        <View
          style={[styles.content, covered && styles.concealed]}
          pointerEvents={covered ? "none" : "auto"}
          accessibilityElementsHidden={covered}
          importantForAccessibility={covered ? "no-hide-descendants" : "auto"}
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: palette.background,
      paddingTop:
        Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) : 0,
    },
    content: { flex: 1 },
    concealed: { opacity: 0 },
  }),
);
