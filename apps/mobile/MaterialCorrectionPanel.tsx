import { useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  ApiError,
  confirmMaterialCorrection,
  findMaterialCorrection,
  previewMaterialCorrection,
  readMaterialCorrections,
  type MaterialCorrectionHistory,
  type MaterialCorrectionPreview,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";
const unit = { G: "g", ML: "ml", UNIT: "adet" };
export function MaterialCorrectionPanel({
  api,
  businessId,
  appointmentId,
  busy,
  run,
  onUpdated,
  onPendingChange,
}: {
  api: MvpApiClient;
  businessId: string;
  appointmentId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onUpdated: () => Promise<void>;
  onPendingChange?: (pending: boolean) => void;
}) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [state, setState] = useState<MaterialCorrectionHistory>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<MaterialCorrectionPreview>();
  const [pending, setPending] = useState<MaterialCorrectionPreview>();
  const [retry, setRetry] = useState(false);
  const [message, setMessage] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const lock = useRef(false),
    rejected = useRef(false);
  function clearPending() {
    setPending(undefined);
    setPreview(undefined);
    setRetry(false);
    onPendingChange?.(false);
  }
  async function refresh(check = pending) {
    const next = await readMaterialCorrections(api, businessId, appointmentId);
    setState(next);
    if (check) {
      const found = findMaterialCorrection(next, check);
      if (
        found ||
        next.expectedOperationId !== check.input.expectedOperationId
      ) {
        await onUpdated();
        clearPending();
        setValues({});
        setReason("");
        setMessage(
          found
            ? "Düzeltme kayıtlı. Stok ve maliyet güncellendi."
            : "Başka bir düzeltme bulundu. Güncel miktarları kontrol et.",
        );
      } else if (rejected.current) {
        clearPending();
        setMessage("Düzeltme reddedildi. Stok farkını yeniden önizle.");
      } else {
        setRetry(true);
        setMessage(
          "Bu düzeltme henüz görünmüyor. Aynı onayı yeniden gönderebilirsin.",
        );
      }
    }
  }
  async function prepare() {
    if (!state || pending) return;
    setMessage("");
    try {
      setPreview(await previewMaterialCorrection(api, state, values, reason));
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Önizleme alınamadı.",
      );
    }
  }
  async function save(command: MaterialCorrectionPreview) {
    if (lock.current) return;
    lock.current = true;
    rejected.current = false;
    setPending(command);
    onPendingChange?.(true);
    setRetry(false);
    setMessage("");
    try {
      await confirmMaterialCorrection(api, command);
      setMessage("Onay alındı, kayıt kontrol ediliyor.");
    } catch (error) {
      rejected.current =
        error instanceof ApiError &&
        [400, 403, 404, 409].includes(error.status);
      setMessage("Onay sonucu henüz doğrulanmadı. Kayıt durumunu kontrol et.");
    }
    try {
      await refresh(command);
    } catch {
      setMessage(
        "Kayıt durumu okunamadı. Aynı işlem korunuyor; önce geçmişi kontrol et.",
      );
    } finally {
      lock.current = false;
    }
  }
  async function more() {
    if (!state?.nextBefore || pending) return;
    const page = await readMaterialCorrections(
      api,
      businessId,
      appointmentId,
      state.nextBefore,
    );
    if (page.expectedOperationId !== state.expectedOperationId) {
      setState(undefined);
      setValues({});
      setPreview(undefined);
      setMessage("Kayıt değişti. Güncel düzeltmeyi aç.");
      return;
    }
    setState({ ...page, history: [...state.history, ...page.history] });
  }
  const button = (
    label: string,
    action: () => void,
    disabled = false,
    primary = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy || disabled}
      style={[
        styles.button,
        primary && styles.primary,
        (busy || disabled) && styles.disabled,
      ]}
      onPress={action}
    >
      <Text style={[styles.buttonText, primary && styles.primaryText]}>
        {label}
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      {!!message && (
        <Text accessibilityRole="alert" style={styles.body}>
          {message}
        </Text>
      )}
      {!state ? (
        button("Sarfı düzelt / geçmişi gör", () => void run(() => refresh()))
      ) : (
        <>
          {pending ? (
            <>
              <Text style={styles.body}>
                Sonuç doğrulanmadan başka düzeltme yapılamaz.
              </Text>
              {button(
                "Kayıt durumunu kontrol et",
                () => void run(() => refresh()),
              )}
              {retry &&
                button(
                  "Aynı onayı yeniden gönder",
                  () => void run(() => save(pending)),
                  false,
                  true,
                )}
            </>
          ) : preview ? (
            <>
              <Text style={styles.heading}>Stok farkı</Text>
              {preview.lines.map((line) => (
                <View key={line.movementId} style={styles.row}>
                  <Text style={styles.body}>
                    {
                      state.items.find(
                        (item) => item.movementId === line.movementId,
                      )?.productName
                    }
                  </Text>
                  <Text style={styles.heading}>
                    {line.before} → {line.after} {unit[line.unit]}
                  </Text>
                  <Text style={styles.body}>
                    {line.direction === "IN" ? "+" : "−"}
                    {line.difference} {unit[line.unit]}
                  </Text>
                </View>
              ))}
              {preview.products.map((product) => (
                <Text key={product.productId} style={styles.body}>
                  {
                    state.items.find(
                      (item) => item.productId === product.productId,
                    )?.productName
                  }
                  : stok {product.stockBefore} → {product.stockAfter}{" "}
                  {unit[product.unit]}
                </Text>
              ))}
              <Text style={styles.body}>
                {preview.available
                  ? "İlk fişin maliyeti kullanılır. Tahsilat ve prim değişmez."
                  : "Stok sınırı aşılıyor; bu liste onaylanamaz."}
              </Text>
              {button(
                "Düzeltmeyi onayla",
                () => void run(() => save(preview)),
                !preview.available,
                true,
              )}
              {button("Miktarları düzenle", () => setPreview(undefined))}
            </>
          ) : (
            <>
              {state.items.length ? (
                <>
                  {state.items.map((line) => (
                    <View key={line.movementId} style={styles.row}>
                      <Text style={styles.body}>
                        {line.serviceName} · {line.productName}
                        {line.colorCode ? " · " + line.colorCode : ""}
                      </Text>
                      <View style={styles.inputRow}>
                        <TextInput
                          accessibilityLabel={
                            line.serviceName +
                            " " +
                            line.productName +
                            " yeni miktar"
                          }
                          style={styles.input}
                          keyboardType="decimal-pad"
                          editable={!busy}
                          maxLength={16}
                          value={values[line.movementId] ?? line.quantity}
                          onChangeText={(value) =>
                            setValues((old) => ({
                              ...old,
                              [line.movementId]: value,
                            }))
                          }
                        />
                        <Text style={styles.body}>{unit[line.unit]}</Text>
                      </View>
                      {line.originalQuantity !== line.quantity && (
                        <Text style={styles.body}>
                          İlk sarf: {line.originalQuantity}
                        </Text>
                      )}
                    </View>
                  ))}
                  <TextInput
                    accessibilityLabel="Düzeltme gerekçesi"
                    style={styles.input}
                    multiline
                    placeholder="Düzeltme gerekçesi"
                    placeholderTextColor={palette.muted}
                    value={reason}
                    editable={!busy}
                    maxLength={200}
                    onChangeText={setReason}
                  />
                  {button(
                    "Stok farkını önizle",
                    () => void run(prepare),
                    !reason.trim(),
                    true,
                  )}
                </>
              ) : (
                <Text style={styles.body}>
                  İlk fişte düzeltilecek ürün yok.
                </Text>
              )}
              {button("Kapat", () => {
                setState(undefined);
                setValues({});
                setReason("");
                setMessage("");
              })}
            </>
          )}
          {state.history.length > 0 && (
            <>
              {button("Düzeltme geçmişi (" + state.revision + ")", () =>
                setHistoryOpen((old) => !old),
              )}
              {historyOpen && (
                <>
                  {state.history.map((entry) => (
                    <View key={entry.operationId} style={styles.row}>
                      <Text style={styles.heading}>
                        {new Date(entry.createdAt).toLocaleString("tr-TR")}
                      </Text>
                      <Text style={styles.body}>{entry.reason}</Text>
                      {entry.lines.map((line) => (
                        <Text key={line.movementId} style={styles.body}>
                          {
                            state.items.find(
                              (item) => item.movementId === line.movementId,
                            )?.productName
                          }{" "}
                          · {line.before} → {line.after} {unit[line.unit]}
                        </Text>
                      ))}
                    </View>
                  ))}
                  {state.nextBefore &&
                    button(
                      "Önceki düzeltmeler",
                      () => void run(more),
                      !!pending,
                    )}
                </>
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
    panel: { gap: 10, paddingVertical: 6 },
    heading: { color: palette.text, fontWeight: "600", fontSize: 14 },
    body: { color: palette.muted, fontSize: 13, lineHeight: 20 },
    row: {
      gap: 5,
      borderBottomWidth: 1,
      borderBottomColor: palette.border,
      paddingVertical: 8,
    },
    inputRow: { flexDirection: "row", alignItems: "center", gap: 10 },
    input: {
      flexGrow: 1,
      color: palette.text,
      padding: 10,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      minHeight: 44,
    },
    button: {
      minHeight: 44,
      padding: 10,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
    },
    primary: { backgroundColor: palette.primary, borderColor: palette.primary },
    buttonText: {
      color: palette.text,
      fontSize: 13,
      fontWeight: "600",
      textAlign: "center",
    },
    primaryText: { color: "#fff" },
    disabled: { opacity: 0.5 },
  }),
);
