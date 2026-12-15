import { useEffect, useRef, useState } from "react";
import {
  Platform,
  Pressable,
  Share,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { launchGrowth, type MvpApiClient } from "@beauty-platform/types";
import { AppText as Text, createThemedStyles } from "./ui";

const shareOrigin = process.env.EXPO_PUBLIC_ORZELL_WEB_ORIGIN;

async function readReferralLinks(
  api: MvpApiClient,
  actorId: string,
  origin: string,
) {
  const codes = await launchGrowth.readOwnCodes(api, actorId);
  return codes.map((item) => ({
    ...item,
    url: launchGrowth.referralShareUrl(origin, item.code),
  }));
}

type Props = {
  api: MvpApiClient;
  actorId: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

export function LaunchInterestPanel({ api, actorId, busy, run }: Props) {
  const styles = useStyles();
  const [interest, setInterest] = useState<Awaited<
    ReturnType<typeof launchGrowth.readInterest>
  > | null>(null);
  const [codes, setCodes] = useState<Awaited<
    ReturnType<typeof readReferralLinks>
  > | null>(null);
  const [consent, setConsent] = useState(false);
  const [confirmWithdrawal, setConfirmWithdrawal] = useState(false);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function loadInterest() {
    setInterest(null);
    setConsent(false);
    setConfirmWithdrawal(false);
    setInterest(await launchGrowth.readInterest(api, actorId));
  }

  async function changeInterest(join: boolean) {
    setInterest(null);
    setConsent(false);
    setConfirmWithdrawal(false);
    setInterest(await launchGrowth.setInterest(api, actorId, join, consent));
  }

  async function loadCodes() {
    if (!shareOrigin) return;
    setCodes(null);
    setCodes(await readReferralLinks(api, actorId, shareOrigin));
  }

  async function shareCode(code: string) {
    if (!shareOrigin) return;
    const current = await readReferralLinks(api, actorId, shareOrigin);
    if (!mounted.current) return;
    setCodes(current);
    const selected = current.find((item) => item.code === code);
    if (selected) await Share.share({ message: selected.url });
  }

  const action = (label: string, onPress: () => void, disabled = busy) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.action, disabled && styles.disabled]}
    >
      <Text>{label}</Text>
    </Pressable>
  );

  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>Yayın bekleme listesi</Text>
      <Text>
        Yayın ilginiz hesabınıza kaydedilir. Bekleme listesi kaydı randevu
        oluşturmaz ve reklam izni vermez. Kaydınızı istediğiniz zaman
        kaldırabilirsiniz.
      </Text>
      {action(
        "Bekleme listesi durumumu kontrol et",
        () => void run(loadInterest),
      )}
      {interest && !interest.registered && (
        <Text accessibilityLiveRegion="polite">
          Bekleme listesi kaydınız yok.
        </Text>
      )}
      {interest?.registered ? (
        <>
          <Text accessibilityLiveRegion="polite">
            Bekleme listesine kayıtlısınız.
          </Text>
          {confirmWithdrawal ? (
            <>
              <Text>Bekleme listesi kaydınız kaldırılsın mı?</Text>
              {action(
                "Kaydımı kaldırmayı onayla",
                () => void run(() => changeInterest(false)),
              )}
              {action("Vazgeç", () => setConfirmWithdrawal(false))}
            </>
          ) : (
            action("Kaydımı kaldır", () => setConfirmWithdrawal(true))
          )}
        </>
      ) : interest?.joiningEnabled ? (
        <>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: consent, disabled: busy }}
            disabled={busy}
            onPress={() => setConsent((value) => !value)}
            style={[styles.action, busy && styles.disabled]}
          >
            <Text>
              {consent ? "✓ " : ""}
              Yayın ilgimin hesabımla kaydedilmesini onaylıyorum.
            </Text>
          </Pressable>
          {action(
            "Bekleme listesine katıl",
            () => void run(() => changeInterest(true)),
            busy || !consent,
          )}
        </>
      ) : (
        interest && <Text>Yeni kayıt şu anda kapalı.</Text>
      )}
      {Boolean(shareOrigin) && (
        <>
          <Text style={styles.heading}>Referans bağlantılarım</Text>
          {action("Referans kodlarımı yükle", () => void run(loadCodes))}
          {codes?.length === 0 && <Text>Geçerli referans kodu yok.</Text>}
          {codes?.map((item) => (
            <View key={item.code} style={styles.panel}>
              <Text>{item.businessName}</Text>
              {item.expiresAt && (
                <Text>
                  Son kullanım:{" "}
                  {new Date(item.expiresAt).toLocaleString("tr-TR")}
                </Text>
              )}
              {Platform.OS === "web" ? (
                <TextInput
                  accessibilityLabel={
                    item.businessName + " referans bağlantısı"
                  }
                  value={item.url}
                  editable={false}
                  selectTextOnFocus
                  style={styles.link}
                />
              ) : (
                action(
                  "Referans bağlantısını paylaş",
                  () => void run(() => shareCode(item.code)),
                )
              )}
            </View>
          ))}
        </>
      )}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12 },
    heading: { fontSize: 18, fontWeight: "600" },
    action: {
      minHeight: 48,
      justifyContent: "center",
      padding: 12,
      borderRadius: 12,
      backgroundColor: palette.raised,
    },
    link: { padding: 12, color: palette.text, backgroundColor: palette.field },
    disabled: { opacity: 0.5 },
  }),
);
