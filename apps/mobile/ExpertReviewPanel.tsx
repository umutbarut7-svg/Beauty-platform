import { useRef, useState } from "react";
import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  EXPERT_REVIEW_KINDS,
  EXPERT_REVIEW_NOTICE,
  expertReviewClient,
  expertReviewLabels,
  type ExpertReviewKind,
  type ExpertReviewShare,
  type ExpertShareOptions,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";

type Props = {
  api: MvpApiClient;
  mode: "owner" | "expert" | "passport";
  businessId?: string;
  appointmentId?: string;
  allowShare?: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const areaLabels = { HAIR: "Saç", SKIN: "Cilt", NAIL: "Tırnak" };
const date = (value: string) => new Date(value).toLocaleDateString("tr-TR");

export function ExpertReviewPanel({
  api,
  mode,
  businessId,
  appointmentId,
  allowShare,
  busy,
  run,
}: Props) {
  const styles = useStyles();
  const palette = useOrzellPalette();
  const client = expertReviewClient(api);
  const [rows, setRows] = useState<ExpertReviewShare[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [options, setOptions] = useState<ExpertShareOptions | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [withdraw, setWithdraw] = useState<string | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [kind, setKind] = useState<ExpertReviewKind>("REVIEWED");
  const [note, setNote] = useState("");
  const key = useRef<string | null>(null);
  const expert = mode === "expert";
  const report = options?.reports.find((item) => item.analysisId === selected);
  const action = (label: string, fn: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      style={[styles.button, (busy || disabled) && styles.disabled]}
      onPress={fn}
    >
      <Text style={styles.action}>{label}</Text>
    </Pressable>
  );
  async function refresh(after?: string) {
    if (!after) setRows(null);
    const page =
      expert && businessId && appointmentId
        ? await client.assigned(businessId, appointmentId)
        : await client.mine(businessId, appointmentId, after);
    setRows((prev) =>
      after
        ? [
            ...(prev ?? []),
            ...page.items.filter(
              (item) => !prev?.some((p) => p.id === item.id),
            ),
          ]
        : page.items,
    );
    setCursor(page.nextCursor);
  }
  const clearDraft = () => {
    setDraft(null);
    setNote("");
    key.current = null;
  };
  const clearShare = () => {
    setOptions(null);
    setSelected(null);
    setAccepted(false);
    key.current = null;
  };
  const already =
    !!report &&
    rows?.some(
      (item) =>
        item.sharingActive &&
        item.report &&
        item.sourceReportId === report.analysisId &&
        item.recipientId === options?.recipientId,
    );
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>Uzman değerlendirmeleri</Text>
      {rows === null ? (
        action("Değerlendirmeleri göster", () => void run(() => refresh()))
      ) : (
        <>
          {action("Güncelle", () => {
            clearDraft();
            clearShare();
            void run(() => refresh());
          })}
          {action("Kapat", () => {
            setRows(null);
            setCursor(null);
            setWithdraw(null);
            clearDraft();
            clearShare();
          })}
          {rows.length === 0 && (
            <Text style={styles.body}>Henüz paylaşılmış rapor yok.</Text>
          )}
          {rows.map((item) => (
            <View key={item.id} style={styles.record}>
              <Text style={styles.title}>
                {areaLabels[item.area]} · {item.serviceName}
              </Text>
              <Text style={styles.body}>
                {item.recipientName} · {date(item.acceptedAt)}
              </Text>
              <Text style={styles.body}>
                {item.revokedAt
                  ? "Paylaşım geri çekildi"
                  : item.sharingActive
                    ? "Geçerlilik: " + date(item.expiresAt)
                    : "Paylaşım geçerli değil"}
              </Text>
              {item.report && (
                <>
                  <Text style={styles.title}>AI raporu (orijinal)</Text>
                  {[
                    ...item.report.observations,
                    ...item.report.steps,
                    ...item.report.limitations,
                  ].map((value, index) => (
                    <Text key={index} style={styles.body}>
                      {value}
                    </Text>
                  ))}
                  <Text style={styles.title}>Uzmanın ayrı notları</Text>
                  {item.reviews.map((review) => (
                    <View key={review.id}>
                      <Text style={styles.action}>
                        {expertReviewLabels[review.kind]} ·{" "}
                        {date(review.createdAt)}
                      </Text>
                      <Text style={styles.body}>{review.note}</Text>
                    </View>
                  ))}
                  {!item.reviews.length && (
                    <Text style={styles.body}>Henüz uzman notu yok.</Text>
                  )}
                </>
              )}
              {expert &&
                item.report &&
                !item.revokedAt &&
                item.reviews.length < 30 &&
                (draft === item.id ? (
                  <>
                    {EXPERT_REVIEW_KINDS.map((value) => (
                      <Pressable
                        key={value}
                        accessibilityRole="radio"
                        accessibilityState={{
                          checked: kind === value,
                          disabled: busy,
                        }}
                        disabled={busy}
                        onPress={() => {
                          setKind(value);
                          key.current = null;
                        }}
                        style={styles.button}
                      >
                        <Text style={styles.action}>
                          {kind === value ? "● " : "○ "}
                          {expertReviewLabels[value]}
                        </Text>
                      </Pressable>
                    ))}
                    <TextInput
                      accessibilityLabel="Uzman notu"
                      multiline
                      maxLength={1000}
                      editable={!busy}
                      value={note}
                      onChangeText={(value) => {
                        setNote(value);
                        key.current = null;
                      }}
                      placeholder="Gözleminizi veya önerinizi yazın"
                      placeholderTextColor={palette.muted}
                      style={styles.input}
                    />
                    {action(
                      "Değerlendirmeyi kaydet",
                      () =>
                        void run(async () => {
                          if (!businessId || !appointmentId) return;
                          key.current ??= randomUUID();
                          await client.append(
                            businessId,
                            appointmentId,
                            item.id,
                            { kind, note, requestId: key.current },
                          );
                          clearDraft();
                          await refresh();
                        }),
                      !note.trim(),
                    )}
                    {action("Vazgeç", clearDraft)}
                  </>
                ) : (
                  action("Uzman notu ekle", () => {
                    clearShare();
                    clearDraft();
                    setDraft(item.id);
                    setKind("REVIEWED");
                  })
                ))}
              {!expert &&
                !item.revokedAt &&
                (withdraw === item.id ? (
                  <>
                    <Text style={styles.body}>
                      Uzmanın rapora erişimi kapatılsın mı?
                    </Text>
                    {action(
                      "İzni geri çek",
                      () =>
                        void run(async () => {
                          await client.revoke(item.id);
                          setWithdraw(null);
                          clearShare();
                          await refresh();
                        }),
                    )}
                    {action("Vazgeç", () => setWithdraw(null))}
                  </>
                ) : (
                  action("Paylaşım iznini kaldır", () => setWithdraw(item.id))
                ))}
            </View>
          ))}
          {cursor &&
            action(
              "Daha eski değerlendirmeler",
              () => void run(() => refresh(cursor)),
            )}
          {mode === "owner" && allowShare && businessId && appointmentId && (
            <>
              {action(
                "Rapor paylaş",
                () =>
                  void run(async () => {
                    clearShare();
                    setOptions(await client.options(businessId, appointmentId));
                  }),
              )}
              {options && (
                <>
                  <Text style={styles.title}>
                    {options.recipientName} · {options.serviceName}
                  </Text>
                  {!options.reports.length && (
                    <Text style={styles.body}>
                      Bu randevuya uygun, geçerli bir rapor bulunamadı.
                    </Text>
                  )}
                  {options.reports.map((item) => (
                    <Pressable
                      key={item.analysisId}
                      disabled={busy}
                      accessibilityRole="radio"
                      accessibilityState={{
                        checked: selected === item.analysisId,
                        disabled: busy,
                      }}
                      style={styles.button}
                      onPress={() => {
                        setSelected(item.analysisId);
                        setAccepted(false);
                        key.current = null;
                      }}
                    >
                      <Text style={styles.action}>
                        {selected === item.analysisId ? "● " : "○ "}
                        {areaLabels[item.area]} · {date(item.createdAt)}
                      </Text>
                      {item.observations.map((value, index) => (
                        <Text key={index} style={styles.body}>
                          {value}
                        </Text>
                      ))}
                    </Pressable>
                  ))}
                  {report &&
                    (already ? (
                      <Text style={styles.body}>
                        Bu rapor zaten bu uzmanla paylaşılmış.
                      </Text>
                    ) : (
                      <>
                        <Text style={styles.body}>{EXPERT_REVIEW_NOTICE}</Text>
                        <Pressable
                          accessibilityRole="checkbox"
                          accessibilityState={{
                            checked: accepted,
                            disabled: busy,
                          }}
                          disabled={busy}
                          onPress={() => setAccepted(!accepted)}
                          style={styles.button}
                        >
                          <Text style={styles.action}>
                            {accepted ? "☑" : "☐"} Paylaşımı kabul ediyorum
                          </Text>
                        </Pressable>
                        {action(
                          "Bu raporu paylaş",
                          () =>
                            void run(async () => {
                              key.current ??= randomUUID();
                              await client.share(businessId, appointmentId, {
                                analysisId: report.analysisId,
                                area: report.area,
                                requestId: key.current,
                                expectedRecipientId: options.recipientId,
                                sourceFingerprint: report.sourceFingerprint,
                              });
                              clearShare();
                              await refresh();
                            }),
                          !accepted,
                        )}
                      </>
                    ))}
                  {action("Vazgeç", clearShare)}
                </>
              )}
            </>
          )}
          <Text style={styles.body}>
            Uzman notları tıbbi uygunluk veya sonuç garantisi değildir.
          </Text>
        </>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((p) =>
  StyleSheet.create({
    panel: {
      gap: 10,
      padding: 12,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 16,
      backgroundColor: p.surface,
    },
    record: {
      gap: 6,
      padding: 10,
      borderRadius: 12,
      backgroundColor: p.raised,
    },
    title: { color: p.text, fontWeight: "600", fontSize: 15 },
    body: { color: p.muted, fontSize: 13, lineHeight: 20 },
    action: { color: p.lavender, fontWeight: "600", fontSize: 13 },
    button: {
      minHeight: 44,
      justifyContent: "center",
      padding: 8,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: p.border,
      gap: 4,
    },
    input: {
      minHeight: 100,
      color: p.text,
      padding: 10,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 10,
      textAlignVertical: "top",
    },
    disabled: { opacity: 0.5 },
  }),
);
