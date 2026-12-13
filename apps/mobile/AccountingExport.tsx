import { useState } from "react";
import {
  Platform,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { accountingExport, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";

export function AccountingExport({
  api,
  businessId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [from, setFrom] = useState("");
  const [through, setThrough] = useState("");
  const [notice, setNotice] = useState("");
  const label =
    Platform.OS === "web"
      ? "Muhasebe CSV indir"
      : "Muhasebe kayıtlarını paylaş";
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Muhasebe dışa aktarımı</Text>
      <Text>
        Geçmiş işletme günlerinin finans, kasa, gider ve personel hakediş
        kayıtları.
      </Text>
      {(
        [
          ["Başlangıç", from, setFrom],
          ["Bitiş", through, setThrough],
        ] as const
      ).map(([field, value, setter]) => (
        <TextInput
          key={field}
          accessibilityLabel={field + " tarihi"}
          placeholder={field + " (YYYY-AA-GG)"}
          placeholderTextColor={palette.muted}
          value={value}
          onChangeText={setter}
          editable={!busy}
          maxLength={10}
          style={styles.input}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        disabled={busy || !from || !through}
        style={styles.button}
        onPress={() => {
          setNotice("");
          void run(async () => {
            const result = await accountingExport.readAccountingExport(api, {
              businessId,
              from,
              through,
            });
            if (!result.rowCount) {
              setNotice("Bu aralıkta aktarılacak kayıt yok.");
              return;
            }
            if (Platform.OS === "web") {
              const url = URL.createObjectURL(
                new Blob(["\uFEFF", result.csv], {
                  type: "text/csv;charset=utf-8",
                }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = `orzell-muhasebe-${from}-${through}.csv`;
              try {
                document.body.append(link);
                link.click();
              } finally {
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }
              setNotice(`${result.rowCount} kayıt içeren CSV hazırlandı.`);
            } else {
              await Share.share({
                message: result.csv,
                title: "ORZELL muhasebe kayıtları",
              });
            }
          });
        }}
      >
        <Text style={{ color: "#fff" }}>{label}</Text>
      </Pressable>
      {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12 },
    title: { fontSize: 18, fontWeight: "600" },
    input: {
      padding: 12,
      color: palette.text,
      backgroundColor: palette.field,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 12,
    },
    button: { backgroundColor: palette.primary, padding: 14, borderRadius: 12 },
  }),
);
