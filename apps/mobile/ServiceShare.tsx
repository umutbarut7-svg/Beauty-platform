import { useState } from "react";
import { Pressable, Share, StyleSheet, TextInput, View } from "react-native";
import {
  businessGrowth as g,
  type MvpApiClient,
  type OrzellShareTarget,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles } from "./ui";
import { ServiceQr } from "./ServiceQr";
import { prepareServiceShare } from "./service-share";

export function ServiceShare({
  api,
  target,
  origin,
  busy,
  run,
}: {
  api: MvpApiClient;
  target: OrzellShareTarget;
  origin: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [draft, setDraft] = useState<Awaited<
    ReturnType<typeof prepareServiceShare>
  > | null>(null);
  const [approved, setApproved] = useState(false);
  const [verified, setVerified] = useState(false);
  const [notice, setNotice] = useState("");
  const [channelId, setChannelId] = useState("");
  const channel = g.connectChannel(channelId);

  async function verify(share = false) {
    if (!draft || !approved) return;
    setVerified(false);
    setNotice("");
    const current = await prepareServiceShare(api, origin, target);
    setDraft(current);
    if (!g.sameServiceShare(draft, current)) {
      setApproved(false);
      setNotice("Yayın bilgileri değişti. Yeniden onaylayın.");
      return;
    }
    setVerified(true);
    if (share)
      await Share.share({
        message: `${current.published.business.name} · ${current.published.service.name}
Hizmeti, fiyatı ve uygun saatleri gör. ORZELL üzerinden randevu al.
${current.url}`,
      });
  }
  return (
    <View style={styles.box}>
      <Text style={styles.heading}>ORZELL Connect</Text>
      <Text>Paylaşım kanalı</Text>
      <View style={styles.channels}>
        {[{ id: "", name: "Genel bağlantı" }, ...g.connectChannels].map(
          (item) => (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityState={{ selected: channelId === item.id }}
              disabled={busy}
              style={[styles.button, channelId === item.id && styles.selected]}
              onPress={() => {
                setChannelId(item.id);
                setApproved(false);
                setVerified(false);
                setNotice("");
              }}
            >
              <Text>{item.name}</Text>
            </Pressable>
          ),
        )}
      </View>
      {channel && (
        <Text>
          Elle paylaşım · {channel.placements.join(" · ")}. {channel.guidance}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={styles.button}
        onPress={() =>
          void run(async () => {
            setDraft(null);
            setApproved(false);
            setVerified(false);
            setNotice("");
            setDraft(await prepareServiceShare(api, origin, target));
          })
        }
      >
        <Text>Paylaşım bağlantısını hazırla</Text>
      </Pressable>
      {draft && (
        <>
          <Text>
            {draft.published.business.name} · {draft.published.service.name}
          </Text>
          {draft.published.professionals.map((staff) => (
            <Text key={staff.id}>
              {staff.displayName} · {staff.price}{" "}
              {draft.published.service.currency} · {staff.durationMinutes}{" "}
              dakika
            </Text>
          ))}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: approved, disabled: busy }}
            disabled={busy}
            onPress={() => {
              setApproved(!approved);
              setVerified(false);
              setNotice("");
            }}
            style={styles.button}
          >
            <Text>
              {approved ? "✓ " : ""}Bu hizmet bağlantısını paylaşmayı
              onaylıyorum
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || !approved }}
            disabled={busy || !approved}
            style={[styles.button, (busy || !approved) && styles.disabled]}
            onPress={() => void run(() => verify())}
          >
            <Text>Bağlantıyı ve QR kodunu göster</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || !approved }}
            disabled={busy || !approved}
            style={[styles.button, (busy || !approved) && styles.disabled]}
            onPress={() => void run(() => verify(true))}
          >
            <Text>Hizmeti paylaş</Text>
          </Pressable>
          {approved && verified && (
            <>
              <TextInput
                accessibilityLabel="Doğrulanmış hizmet bağlantısı"
                value={draft.url}
                editable={false}
                selectTextOnFocus
                style={styles.link}
              />
              <ServiceQr key={draft.url} url={draft.url} />
            </>
          )}
          {notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
        </>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    box: {
      gap: 12,
      padding: 16,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 16,
    },
    heading: { fontSize: 18, fontWeight: "700" },
    channels: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    selected: { borderWidth: 1, borderColor: palette.lavender },
    button: { padding: 14, borderRadius: 12, backgroundColor: palette.raised },
    link: {
      padding: 12,
      color: palette.text,
      backgroundColor: palette.field,
      borderRadius: 10,
    },
    disabled: { opacity: 0.5 },
  }),
);
