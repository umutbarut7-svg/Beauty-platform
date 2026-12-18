import { materialLabel } from "./material-label";
import { correctionReviewGroups } from "./material-correction-review";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import {
  ApiError,
  formatMinorUnits,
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
        button("Sarfı düzelt", () => void run(() => refresh()))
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
              <Text style={styles.heading}>Onaydan önce kontrol et</Text>
              {correctionReviewGroups(state, preview).map((group) => (
                <View key={group.productId} style={styles.stock}>
                  <Text style={styles.heading}>
                    {materialLabel(group.item)}
                  </Text>
                  {group.lines.map(({ line, serviceName }) => (
                    <View key={line.movementId} style={styles.reviewLine}>
                      {!!serviceName && (
                        <Text style={styles.body}>{serviceName}</Text>
                      )}
                      <View style={styles.summaryLine}>
                        <Text style={styles.body}>Sarf</Text>
                        <Text style={styles.heading}>
                          {line.before} → {line.after} {unit[line.unit]}
                        </Text>
                      </View>
                      <Text style={styles.body}>
                        Stok {line.direction === "IN" ? "+" : "−"}
                        {line.difference} {unit[line.unit]}
                      </Text>
                    </View>
                  ))}
                  {group.stock && (
                    <View style={styles.summaryLine}>
                      <Text style={styles.body}>Stok · Önce → Sonra</Text>
                      <Text style={styles.heading}>
                        {group.stock.stockBefore} → {group.stock.stockAfter}{" "}
                        {unit[group.stock.unit]}
                      </Text>
                    </View>
                  )}
                  {!!group.stock && !group.stock.available && (
                    <Text accessibilityRole="alert" style={styles.body}>
                      Stok sınırı aşılıyor.
                    </Text>
                  )}
                  {group.cost &&
                    preview.costPreview?.status === "AVAILABLE" && (
                      <View style={styles.summaryLine}>
                        <Text style={styles.body}>Sarf maliyeti</Text>
                        <Text style={styles.heading}>
                          {formatMinorUnits(
                            group.cost.beforeMinor,
                            preview.costPreview.currency,
                            preview.costPreview.minorUnit,
                          )}
                          {" → "}
                          {formatMinorUnits(
                            group.cost.afterMinor,
                            preview.costPreview.currency,
                            preview.costPreview.minorUnit,
                          )}
                        </Text>
                      </View>
                    )}
                  {!group.lines.length && (
                    <Text style={styles.body}>Bu ürünün sarfı değişmiyor.</Text>
                  )}
                </View>
              ))}
              {preview.costPreview?.status === "AVAILABLE" &&
                (() => {
                  const cost = preview.costPreview;
                  const money = (value: string) =>
                    formatMinorUnits(value, cost.currency, cost.minorUnit);
                  return (
                    <View style={styles.costTotal}>
                      <Text style={styles.body}>
                        Toplam sarf maliyeti · {cost.currency}
                      </Text>
                      <Text style={styles.totalAmount}>
                        {money(cost.beforeMinor)} → {money(cost.afterMinor)}
                      </Text>
                      <View style={styles.summaryLine}>
                        <Text style={styles.body}>Maliyet farkı</Text>
                        <Text style={styles.heading}>
                          {money(cost.deltaMinor)}
                        </Text>
                      </View>
                    </View>
                  );
                })()}
              {preview.costPreview?.status === "UNAVAILABLE" && (
                <Text accessibilityRole="alert" style={styles.body}>
                  Maliyet veya para birimi doğrulanamadı; maliyet toplamı
                  gösterilmiyor.
                </Text>
              )}
              <Text style={styles.body}>Gerekçe: {preview.reason}</Text>
              <Text style={styles.body}>
                {preview.available
                  ? "İlk fişin maliyeti ve toplam yuvarlama korunur; tahsilat ve prim değişmez."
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
                      <Text style={styles.heading}>{materialLabel(line)}</Text>
                      <View style={styles.summaryLine}>
                        <Text style={[styles.body, styles.service]}>
                          {line.serviceName}
                        </Text>
                        <View style={styles.inputRow}>
                          <TextInput
                            accessibilityLabel={
                              line.serviceName +
                              " " +
                              materialLabel(line) +
                              " yeni miktar, " +
                              unit[line.unit]
                            }
                            style={[styles.input, styles.quantity]}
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
                      </View>
                      {line.originalQuantity !== line.quantity && (
                        <Text style={styles.body}>
                          İlk sarf: {line.originalQuantity} {unit[line.unit]}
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
                      {entry.lines.map((line) => {
                        const item = state.items.find(
                          (item) => item.movementId === line.movementId,
                        );
                        return (
                          <View key={line.movementId}>
                            <Text style={styles.heading}>
                              {materialLabel(item)}
                            </Text>
                            <View style={styles.summaryLine}>
                              <Text style={styles.body}>
                                {item?.serviceName}
                              </Text>
                              <Text style={styles.heading}>
                                {line.before} → {line.after} {unit[line.unit]}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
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
    summaryLine: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 6,
    },
    service: { flexShrink: 1 },
    stock: {
      borderColor: palette.border,
      borderWidth: 1,
      backgroundColor: palette.surface,
      borderRadius: 12,
      padding: 14,
      gap: 8,
    },
    reviewLine: {
      paddingTop: 8,
      borderTopWidth: 1,
      borderTopColor: palette.border,
      gap: 4,
    },
    costTotal: {
      padding: 14,
      gap: 8,
      borderRadius: 14,
      backgroundColor: palette.raised,
      borderColor: palette.border,
      borderWidth: 1,
    },
    totalAmount: {
      color: palette.text,
      fontSize: 18,
      fontWeight: "600",
    },
    inputRow: {
      flexDirection: "row",
      maxWidth: "100%",
      flexWrap: "wrap",
      alignItems: "center",
      gap: 6,
    },
    quantity: { flexGrow: 0, flexShrink: 1, minWidth: 76, textAlign: "right" },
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
