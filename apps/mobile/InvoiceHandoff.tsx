import { useState } from "react";
import {
  Platform,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  formatMinorUnits,
  invoiceHandoffs,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles } from "./ui";

export function InvoiceHandoff({
  api,
  businessId,
  ticketId,
  busy,
  run,
}: {
  api: MvpApiClient;
  businessId: string;
  ticketId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const scope = { businessId, ticketId };
  const [data, setData] = useState<invoiceHandoffs.InvoiceHandoff | null>();
  const [reference, setReference] = useState("");
  const [issuedDay, setIssuedDay] = useState("");
  const [amountLira, setAmountLira] = useState("");
  const button = (
    label: string,
    action: () => Promise<void>,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={() => void run(action)}
      style={styles.button}
    >
      <Text style={{ color: "#fff" }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Fatura hazırlığı</Text>
      <Text>Muhasebeciniz e-Arşiv faturayı GİB Portalı’nda düzenler.</Text>
      {button("Fatura durumunu getir", async () =>
        setData(await invoiceHandoffs.read(api, scope)),
      )}
      {data === null && (
        <>
          <Text>Adisyon için hazırlık kaydı bulunamadı.</Text>
          {button("Fatura hazırlığını oluştur", async () =>
            setData(await invoiceHandoffs.prepare(api, scope)),
          )}
        </>
      )}
      {data && (
        <>
          <Text>
            Hazırlanan adisyon toplamı{" "}
            {formatMinorUnits(data.totalMinor, data.currency)}
          </Text>
          <Text accessibilityLiveRegion="polite">
            {invoiceHandoffs.reconciliationLabels[data.reconciliation]}
          </Text>
          {data.saleChanged && (
            <Text accessibilityRole="alert">
              Adisyon hazırlıktan sonra değişti. Muhasebeciniz tutarı ve
              satırları kontrol etmeli.
            </Text>
          )}
          {button(
            Platform.OS === "web"
              ? "Fatura hazırlığı CSV indir"
              : "Fatura hazırlığını paylaş",
            async () => {
              const csv = invoiceHandoffs.accountantCsv(data);
              if (Platform.OS === "web") {
                const url = URL.createObjectURL(
                  new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }),
                );
                const link = document.createElement("a");
                link.href = url;
                link.download = "orzell-fatura-hazirligi.csv";
                try {
                  document.body.append(link);
                  link.click();
                } finally {
                  link.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 1000);
                }
              } else {
                await Share.share({
                  message: csv,
                  title: "ORZELL fatura hazırlığı",
                });
              }
            },
          )}
          {data.external ? (
            <Text>
              {data.external.reference} · {data.external.issuedDay} ·{" "}
              {formatMinorUnits(data.external.amountMinor, data.currency)}
            </Text>
          ) : (
            <>
              <Text>Portalda düzenlenen belge numarası</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Portalda düzenlenen belge numarası"
                value={reference}
                onChangeText={setReference}
                autoCapitalize="characters"
                maxLength={64}
                editable={!busy}
              />
              <Text>Düzenleme tarihi (YYYY-AA-GG)</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Düzenleme tarihi"
                value={issuedDay}
                onChangeText={setIssuedDay}
                maxLength={10}
                editable={!busy}
              />
              <Text>Belge tutarı (TL)</Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="Belge tutarı (TL)"
                value={amountLira}
                onChangeText={setAmountLira}
                keyboardType="decimal-pad"
                maxLength={18}
                editable={!busy}
              />
              {button(
                "Düzenlenen belgeyi kaydet",
                async () =>
                  setData(
                    await invoiceHandoffs.recordIssued(api, scope, {
                      reference,
                      issuedDay,
                      amountLira,
                    }),
                  ),
                !reference.trim() || !issuedDay || !amountLira.trim(),
              )}
            </>
          )}
        </>
      )}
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
