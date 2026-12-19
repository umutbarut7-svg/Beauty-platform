import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import {
  passportProductNames,
  assistantCanAsk,
  assistantCanSubmitQuestion,
  customerAssistant as assistant,
  type AssistantResponse,
  type MvpApiClient,
} from "@beauty-platform/types";
import { passportServiceName, type PassportItem } from "./passport-page";
import { AppText as Text, createThemedStyles } from "./ui";

type Props = {
  api: MvpApiClient;
  actorId: string;
  entries: readonly PassportItem[];
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onBook: (
    businessId: string,
    suggestion: Parameters<typeof assistant.readBookableSuggestion>[2],
  ) => Promise<void>;
};

function Action({
  label,
  onPress,
  busy,
  selected,
}: {
  label: string;
  onPress: () => void;
  busy: boolean;
  selected?: boolean;
}) {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy, selected }}
      disabled={busy}
      onPress={onPress}
      style={[styles.action, selected && styles.selected]}
    >
      <Text>{label}</Text>
    </Pressable>
  );
}

export function PassportAssistant(props: Props) {
  const styles = useStyles();
  const { api, actorId, busy, run } = props;
  const [open, setOpen] = useState(false);
  const [choices, setChoices] = useState<assistant.BusinessChoice[] | null>(
    null,
  );
  const [businessId, setBusinessId] = useState("");
  const selected = choices?.find((choice) => choice.businessId === businessId);
  async function refresh() {
    setOpen(true);
    setBusinessId("");
    setChoices(null);
    const available = await assistant.readChoices(api, actorId);
    setChoices(available);
    if (available.length === 1) setBusinessId(available[0]!.businessId);
  }

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Kişisel bakım asistanı</Text>
      {!open ? (
        <Action
          label="Asistanı aç"
          onPress={() => void run(refresh)}
          busy={busy}
        />
      ) : (
        <>
          <Text>
            Bir işletme seç. Asistan seçilen işletmede hesabına bağlı bakım
            kayıtların üzerinden yanıt verir.
          </Text>
          {choices?.length === 0 && (
            <Text>Asistana uygun bağlı işletme bulunamadı.</Text>
          )}
          {choices?.map((choice) => (
            <Action
              key={choice.businessId}
              label={choice.name}
              onPress={() => setBusinessId(choice.businessId)}
              busy={busy}
              selected={choice.businessId === businessId}
            />
          ))}
          {selected && (
            <Questions
              key={JSON.stringify([actorId, selected.businessId])}
              {...props}
              selected={selected}
            />
          )}
          <Action
            label="Bağlı işletmeleri yenile"
            onPress={() => void run(refresh)}
            busy={busy}
          />
          <Action
            label="Asistanı kapat"
            busy={busy}
            onPress={() => {
              setBusinessId("");
              setChoices(null);
              setOpen(false);
            }}
          />
        </>
      )}
    </View>
  );
}

function Questions({
  api,
  entries,
  busy,
  run,
  onBook,
  selected,
}: Props & { selected: assistant.BusinessChoice }) {
  const styles = useStyles();
  const [response, setResponse] = useState<{
    question: assistant.Question;
    value: AssistantResponse;
    evaluatedAt: number;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const blocked =
    failed || !assistantCanSubmitQuestion(response?.value ?? null);
  const date = (instant: string) =>
    new Date(instant).toLocaleDateString("tr-TR", {
      timeZone: selected.timezone,
    });

  async function ask(question: assistant.Question) {
    if (blocked) return;
    setResponse(null);
    try {
      setResponse({
        question,
        value: await assistant.ask(
          api,
          selected.businessId,
          question,
          assistantCanAsk(response?.value ?? null)
            ? (response?.value ?? null)
            : null,
        ),
        evaluatedAt: Date.now(),
      });
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }

  const result = response
    ? assistant.view(response.value, response.question, response.evaluatedAt)
    : null;
  return (
    <View style={styles.section}>
      <Text>Seçilen işletme · {selected.name}</Text>
      {!blocked &&
        (Object.keys(assistant.questions) as assistant.Question[]).map(
          (question) => (
            <Action
              key={question}
              label={question}
              busy={busy}
              onPress={() => void run(() => ask(question))}
            />
          ),
        )}
      {failed && (
        <Text accessibilityLiveRegion="polite">İstek doğrulanamadı.</Text>
      )}
      {response?.value.pendingAction && (
        <Text accessibilityLiveRegion="polite">
          Asistan oturumu işlem onayı bekliyor.
        </Text>
      )}
      {response &&
        result?.kind === "unavailable" &&
        !response.value.pendingAction && (
          <Text accessibilityLiveRegion="polite">
            {response.value.status === "NEEDS_INFORMATION"
              ? "Bu işletmedeki profil bilgilerin doğrulanamadı."
              : "Bu soru için gösterilebilir sonuç bulunamadı."}
          </Text>
        )}
      {result?.kind === "preferences" && (
        <View style={styles.section}>
          <Text style={styles.heading}>Bakım tercihleri</Text>
          {result.state !== "available" && (
            <Text>Yeterli tercih bilgisi yok.</Text>
          )}
          {result.preferences.map((item, index) => (
            <Text key={index}>
              {item.value} ·{" "}
              {item.certainty === "SUPPORTED"
                ? "Kayıtlarla desteklenen tercih"
                : "Olası tercih"}
            </Text>
          ))}
        </View>
      )}
      {result?.kind === "history" && (
        <View style={styles.section}>
          <Text style={styles.heading}>Tamamlanan hizmetler</Text>
          {result.state === "empty" && (
            <Text>Tamamlanan hizmet bulunamadı.</Text>
          )}
          {result.state === "unavailable" && (
            <Text>Hizmet geçmişi doğrulanamadı.</Text>
          )}
          {result.items.map((item) => (
            <Text key={item.appointmentId}>
              {passportServiceName(
                entries,
                selected.businessId,
                item.appointmentId,
                item.startsAt,
              ) ?? "Tamamlanan hizmet"}{" "}
              · {date(item.startsAt)}{" "}
              {passportProductNames(
                entries,
                selected.businessId,
                item.appointmentId,
                item.startsAt,
              )}
            </Text>
          ))}
        </View>
      )}
      {result?.kind === "suggestions" && (
        <View style={styles.section}>
          <Text style={styles.heading}>Bakım önerisi</Text>
          {!result.items.length && <Text>Güncel öneri bulunamadı.</Text>}
          {result.items.map((item) => {
            const history = assistant.suggestionHistory(
              entries,
              selected.businessId,
              item,
              response?.evaluatedAt ?? 0,
            );
            return (
              <View key={item.kind} style={styles.section}>
                {item.kind === "maintenance" && (
                  <Text>
                    {date(item.windowStart)} – {date(item.windowEnd)}
                  </Text>
                )}
                {history && (
                  <Text>
                    {history.name} · Pasaportta {history.count} ziyaret · Son
                    ziyaret {date(history.lastVisit)}
                  </Text>
                )}
                {history?.reconsider && (
                  <Text>
                    Son ziyaretinden memnun kalmadığını belirttin. Yeni
                    randevudan önce alternatifleri uzmanına danışabilirsin.
                  </Text>
                )}
                {item.serviceId && !history?.reconsider && (
                  <Action
                    label="Önerilen hizmetin randevu seçeneklerini gör"
                    busy={busy}
                    onPress={() =>
                      void run(() => onBook(selected.businessId, item))
                    }
                  />
                )}
              </View>
            );
          })}
        </View>
      )}
      {blocked && !response?.value.pendingAction && (
        <Action
          label="Yeni soru başlat"
          busy={busy}
          onPress={() => {
            setResponse(null);
            setFailed(false);
          }}
        />
      )}
    </View>
  );
}

const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    section: { gap: 10 },
    heading: { fontSize: 18, fontWeight: "600" },
    action: {
      minHeight: 48,
      justifyContent: "center",
      padding: 10,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 8,
    },
    selected: {
      backgroundColor: palette.raised,
      borderColor: palette.lavender,
    },
  }),
);
