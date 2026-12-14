import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { ApiError, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, createThemedStyles } from "./ui";

type Receipt = { id: string; requestedAt: string; completedAt: string | null };
const path = "/auth/account-deletion";

export function AccountDeletion({ api }: { api: MvpApiClient }) {
  const styles = useStyles();
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(true);
  const [mustCheckStatus, setMustCheckStatus] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const mounted = useRef(false);

  async function submit() {
    if (running.current || mustCheckStatus || !password) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await api.request<Receipt>(path, "POST", {
        password,
        confirm: true,
      });
      if (mounted.current) {
        setReceipt(result);
        setConfirming(false);
      }
    } catch (error) {
      if (mounted.current) {
        const rejectedPassword =
          error instanceof ApiError && error.status === 403;
        if (!rejectedPassword) {
          setMustCheckStatus(true);
          setConfirming(false);
        }
        setMessage(
          rejectedPassword
            ? "Hesap parolası doğrulanamadı."
            : "Sonuç doğrulanamadı. Tekrar göndermeden önce talep durumunu kontrol edin.",
        );
      }
    } finally {
      running.current = false;
      if (mounted.current) {
        setPassword("");
        setBusy(false);
      }
    }
  }

  const status = useCallback(
    async (showEmptyStatus = false) => {
      if (running.current) return;
      running.current = true;
      setBusy(true);
      setMessage("");
      try {
        const { request } = await api.request<{ request: Receipt | null }>(
          path,
        );
        if (mounted.current) {
          setReceipt(request);
          setMustCheckStatus(false);
          if (request) {
            setPassword("");
            setConfirming(false);
          } else if (showEmptyStatus) {
            setMessage("Kayıtlı hesap silme talebiniz yok.");
          }
        }
      } catch {
        if (mounted.current) setMessage("Talep durumu şu anda doğrulanamadı.");
      } finally {
        running.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [api],
  );

  useEffect(() => {
    mounted.current = true;
    void status();
    return () => {
      mounted.current = false;
    };
  }, [status]);

  const action = (label: string, press: () => void, disabled = busy) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={press}
      style={[styles.action, disabled && styles.disabled]}
    >
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Hesabı sil</Text>
      <Text style={styles.body}>
        Hesabınızın ve hesabınıza bağlı kişisel verilerin silinmesini buradan
        isteyebilirsiniz. Yasal olarak saklanması gereken işlem kayıtları
        korunabilir. Talep tamamlandığında bu hesapla giriş yapamazsınız.
      </Text>
      {receipt ? (
        <Text accessibilityLiveRegion="polite" style={styles.body}>
          {receipt.completedAt
            ? "Talep tamamlandı."
            : "Silme talebiniz alındı ve işleniyor."}
          {" Talep numarası: "}
          {receipt.id}
        </Text>
      ) : confirming ? (
        <>
          <Text style={styles.body}>
            Onayladığınızda mevcut fotoğraf izinleriniz geri çekilir. Devam
            etmek için hesabınızın parolasını girin.
          </Text>
          <TextInput
            accessibilityLabel="Hesap parolası"
            autoCapitalize="none"
            autoComplete="current-password"
            editable={!busy}
            maxLength={256}
            onChangeText={setPassword}
            placeholder="Hesap parolası"
            secureTextEntry
            style={styles.input}
            value={password}
          />
          {action(
            "Silme talebini onayla",
            () => void submit(),
            busy || !password,
          )}
          {action("Vazgeç", () => {
            setPassword("");
            setConfirming(false);
          })}
        </>
      ) : (
        action(
          "Hesabı silme talebi oluştur",
          () => setConfirming(true),
          busy || mustCheckStatus,
        )
      )}
      {action("Talep durumunu kontrol et", () => void status(true))}
      {message ? (
        <Text accessibilityLiveRegion="polite" style={styles.body}>
          {message}
        </Text>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 10 },
    heading: { color: palette.text, fontSize: 17, fontWeight: "700" },
    body: { color: palette.muted, fontSize: 14, lineHeight: 21 },
    action: {
      borderWidth: 1,
      borderColor: palette.muted,
      borderRadius: 10,
      minHeight: 44,
      padding: 12,
    },
    actionText: { color: palette.text, fontWeight: "600" },
    disabled: { opacity: 0.5 },
    input: {
      borderWidth: 1,
      borderColor: palette.muted,
      borderRadius: 10,
      padding: 12,
      color: palette.text,
    },
  }),
);
