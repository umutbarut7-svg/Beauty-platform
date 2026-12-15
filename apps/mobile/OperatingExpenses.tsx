import { useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  formatMinorUnits,
  operatingExpenses,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";

const { categories, expenseRoute, expenseAmount, readExpenses } =
  operatingExpenses;
const categoryKeys = Object.keys(categories) as operatingExpenses.Category[];

export function OperatingExpenses({
  writable,
  api,
  businessId,
  busy,
  run,
}: {
  writable: boolean;
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [day, setDay] = useState("");
  const [category, setCategory] = useState<operatingExpenses.Category>("RENT");
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [page, setPage] = useState<operatingExpenses.Page | null>(null);
  const [selected, setSelected] = useState<operatingExpenses.Expense | null>(
    null,
  );
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef(new Map<string, string>());

  async function load(after?: string) {
    const next = await readExpenses(api, businessId, day, after);
    setPage(after ? operatingExpenses.appendExpenses(page, next, after) : next);
  }

  async function record() {
    setNotice("");
    const route = expenseRoute(businessId);
    const path = selected ? route + "/" + selected.id + "/reverse" : route;
    const payload = selected
      ? { memo: reason.trim() }
      : {
          day,
          category,
          amountMinor: expenseAmount(amount),
          memo: memo.trim(),
        };
    const intent = JSON.stringify([path, payload]);
    const requestId =
      pending.current.get(intent) ??
      "expense-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    pending.current.set(intent, requestId);
    await api.request(path, "POST", { ...payload, requestId });
    pending.current.delete(intent);
    setPage(null);
    if (selected) {
      setSelected(null);
      setReason("");
      setNotice("Ters kayıt bugünün işletme tarihine işlendi.");
    } else {
      setMemo("");
      setAmount("");
      setNotice("Gider kaydedildi.");
    }
    await load();
  }

  const action = (label: string, fn: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={fn}
      style={[styles.action, (busy || disabled) && styles.disabled]}
    >
      <Text>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.panel}>
      <Text accessibilityRole="header" style={styles.title}>
        İşletme giderleri
      </Text>
      <Text>Gider kaydı kasa bakiyesini değiştirmez.</Text>
      <TextInput
        accessibilityLabel="İşletme günü"
        placeholder="İşletme günü (YYYY-AA-GG)"
        placeholderTextColor={palette.muted}
        value={day}
        maxLength={10}
        editable={!busy}
        style={styles.field}
        onChangeText={(value) => {
          setDay(value);
          setPage(null);
          setSelected(null);
          setReason("");
          setNotice("");
        }}
      />
      {action("Giderleri görüntüle", () => void run(() => load()), !day)}
      {page?.day === day && (
        <>
          <Text>
            {page.nextCursor
              ? "Gün toplamı için kalan giderleri yükleyin."
              : "Ters kayıtlar sonrası net gider " +
                formatMinorUnits(
                  operatingExpenses.netExpenses(page) ?? "0",
                  "TRY",
                )}
          </Text>
          {!page.records.length && <Text>Bu gün için gider kaydı yok.</Text>}
          {page.records.map((row) => (
            <View key={row.id} style={styles.panel}>
              <Text>
                {categories[row.category]} ·{" "}
                {formatMinorUnits(row.amountMinor, "TRY")}
              </Text>
              <Text>{row.memo}</Text>
              {row.reversalOfId ? (
                <Text>Ters kayıt</Text>
              ) : row.reversed ? (
                <Text>Ters kaydı var</Text>
              ) : (
                writable &&
                action("Ters kayıt oluştur", () => {
                  setSelected(row);
                  setReason("");
                })
              )}
            </View>
          ))}
          {page.nextCursor &&
            action(
              "Daha fazla gider",
              () => void run(() => load(page.nextCursor ?? undefined)),
            )}
        </>
      )}
      {!writable ? null : selected ? (
        <>
          <Text>
            {formatMinorUnits(selected.amountMinor, "TRY")} gideri bugünün
            tarihiyle ters kaydedilecek.
          </Text>
          <TextInput
            accessibilityLabel="Ters kayıt nedeni"
            placeholder="Ters kayıt nedeni"
            placeholderTextColor={palette.muted}
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            editable={!busy}
            style={styles.field}
          />
          {action("Ters kaydı onayla", () => void run(record), !reason.trim())}
          {action("Vazgeç", () => setSelected(null))}
        </>
      ) : (
        <>
          <Text>Gider türü</Text>
          <View style={styles.options}>
            {categoryKeys.map((value) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{
                  selected: category === value,
                  disabled: busy,
                }}
                disabled={busy}
                onPress={() => setCategory(value)}
                style={[
                  styles.field,
                  category === value && { borderColor: palette.primary },
                ]}
              >
                <Text>{categories[value]}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            accessibilityLabel="Gider tutarı (TL)"
            placeholder="Tutar (TL)"
            placeholderTextColor={palette.muted}
            keyboardType="decimal-pad"
            value={amount}
            onChangeText={setAmount}
            editable={!busy}
            style={styles.field}
          />
          <TextInput
            accessibilityLabel="Gider açıklaması"
            placeholder="Gider açıklaması"
            placeholderTextColor={palette.muted}
            value={memo}
            onChangeText={setMemo}
            maxLength={300}
            editable={!busy}
            style={styles.field}
          />
          {action(
            "Gider kaydet",
            () => void run(record),
            !day || !memo.trim() || !amount.trim(),
          )}
        </>
      )}
      {!!notice && <Text accessibilityRole="alert">{notice}</Text>}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 8 },
    options: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    title: { fontSize: 18, fontWeight: "600" },
    field: {
      padding: 10,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.field,
      color: palette.text,
    },
    action: {
      padding: 10,
      borderColor: palette.primary,
      borderWidth: 1,
      borderRadius: 12,
    },
    disabled: { opacity: 0.5 },
  }),
);
