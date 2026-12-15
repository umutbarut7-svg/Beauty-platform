import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, TextInput, View, StyleSheet } from "react-native";
import {
  assistantPrompts,
  assistantCanAsk,
  assistantCanSubmitQuestion,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles } from "./ui";
import {
  createAssistantClient,
  type AssistantKind,
  type AssistantResponse,
} from "./assistant-client";

import {
  allowedResultTool,
  type AssistantResultTool,
} from "./assistant-result-routing";

const titles: Record<AssistantKind, string> = {
  BUSINESS_GROWTH: "İşletme asistanı",
  CUSTOMER_BEAUTY: "Kişisel bakım asistanı",
  PROFESSIONAL_COPILOT: "Profesyonel asistan",
};
type Props = {
  authScopeKey: string;
  renderResult?: (
    tool: AssistantResultTool,
    result: unknown,
    request: string,
  ) => ReactNode;
  api: MvpApiClient;
  businessId: string;
  kind: AssistantKind;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
export function AssistantPanel(props: Props) {
  if (!props.authScopeKey.trim()) return null;
  return (
    <Panel
      key={JSON.stringify([props.authScopeKey, props.businessId, props.kind])}
      {...props}
    />
  );
}
function Panel({ api, businessId, kind, busy, run, renderResult }: Props) {
  const styles = useStyles();
  const [response, setResponse] = useState<AssistantResponse | null>(null);
  const [message, setMessage] = useState("");
  const [lastRequest, setLastRequest] = useState("");
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);
  const input = useRef<TextInput>(null);
  const locked = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    setResponse(null);
    setMessage("");
    setLastRequest("");
    setFailed(false);
    setSending(false);
    return () => {
      generation.current += 1;
      locked.current = false;
    };
  }, [api]);
  const blocked = !assistantCanSubmitQuestion(response);
  async function send(question: string) {
    if (locked.current || busy || failed || !question.trim() || blocked) return;
    locked.current = true;
    setSending(true);
    setFailed(false);
    const current = ++generation.current;
    try {
      const client = createAssistantClient(api, businessId);
      const active = assistantCanAsk(response) ? response : null;
      const session = active ?? (await client.start(kind));
      if (current !== generation.current) return;
      setResponse(session);
      if (!assistantCanAsk(session)) return;
      const result = await client.ask(session.sessionId, question);
      if (current !== generation.current) return;
      if (result.sessionId !== session.sessionId)
        throw new Error("Assistant session mismatch");
      setResponse(result);
      setLastRequest(question);
      setMessage("");
    } catch (error) {
      if (current === generation.current) {
        setMessage(question);
        setFailed(true);
        throw error;
      }
    } finally {
      if (current === generation.current) {
        locked.current = false;
        setSending(false);
      }
    }
  }
  const resultTool = response ? allowedResultTool(kind, response) : null;
  return (
    <View style={styles.panel}>
      <Text style={styles.heading}>{titles[kind]}</Text>
      <Text>
        Bir soru seç veya kendi cümlelerinle anlat. Hassas kişisel bilgi
        paylaşma.
      </Text>
      {!blocked &&
        !failed &&
        assistantPrompts[kind].map((prompt) => (
          <Pressable
            key={prompt}
            style={styles.prompt}
            accessibilityRole="button"
            disabled={busy || sending}
            onPress={() => void run(() => send(prompt))}
          >
            <Text>{prompt}</Text>
          </Pressable>
        ))}
      {kind === "CUSTOMER_BEAUTY" && !blocked && !failed && (
        <Pressable
          accessibilityRole="button"
          disabled={busy || sending}
          onPress={() => {
            setMessage("Hizmet bul: ");
            input.current?.focus();
          }}
        >
          <Text>Hizmet bul</Text>
        </Pressable>
      )}
      <TextInput
        ref={input}
        accessibilityLabel="Asistana soru"
        value={message}
        onChangeText={setMessage}
        maxLength={2000}
        multiline
        editable={!busy && !sending && !blocked && !failed}
        style={styles.input}
      />
      <Pressable
        accessibilityRole="button"
        disabled={busy || sending || blocked || failed || !message.trim()}
        style={styles.button}
        onPress={() => void run(() => send(message))}
      >
        <Text style={styles.white}>Sor</Text>
      </Pressable>
      {sending && (
        <Text accessibilityLiveRegion="polite">Yanıt hazırlanıyor.</Text>
      )}
      {failed && (
        <Text accessibilityRole="alert">
          Yanıt alınamadı. Sorunu düzenleyip tekrar gönderebilirsin.
        </Text>
      )}
      {response && !failed && response.status !== "COMPLETED" && (
        <Text>
          {response.pendingAction || response.status === "NEEDS_CONFIRMATION"
            ? "İşlem onay bekliyor."
            : response.status === "FAILED"
              ? "İşlem başarısız."
              : response.status === "CANCELLED"
                ? "Oturum iptal edildi."
                : response.status === "NEEDS_INFORMATION"
                  ? "Ek bilgi gerekiyor."
                  : response.status === "NO_MATCH"
                    ? "Uygun sonuç bulunamadı."
                    : "Asistan oturumu açık."}
        </Text>
      )}
      {response?.pendingAction && (
        <Text>
          Bu işlem onay gerektiriyor. Bu ekranda onay verilmez. Yeni soru
          başlatmak bekleyen sunucu işlemini iptal etmez.
        </Text>
      )}
      {response?.status === "NEEDS_INFORMATION" &&
        ["customerId", "professionalId"].includes(
          response.question?.field ?? "",
        ) && (
          <Text>
            Bu işletmede hesabınıza bağlı tekil aktif profil bulunamadı. Profil
            kimliği yazmayın; profil bağlantınızı kontrol edin.
          </Text>
        )}
      {response?.status === "NEEDS_INFORMATION" &&
        response.question?.field === "service" && (
          <Text>Aradığın hizmeti yaz. Örnek: Hizmet bul: saç kesimi</Text>
        )}
      {response?.meta.capability === "NOT_AVAILABLE" && (
        <Text>Bu özellik şu anda kullanılamıyor.</Text>
      )}
      {response?.result != null &&
        !failed &&
        (resultTool && renderResult ? (
          renderResult(resultTool, response.result, lastRequest)
        ) : (
          <Text>Ayrıntılı sonuç gösterilemiyor.</Text>
        ))}
      {(blocked || failed) && !sending && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={styles.button}
          onPress={() => {
            if (locked.current || busy) return;
            generation.current += 1;
            setResponse(null);
            if (!failed) setMessage("");
            setFailed(false);
          }}
        >
          <Text style={styles.white}>
            {failed ? "Sorumu düzenle" : "Yeni soru başlat"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12, marginVertical: 16 },
    prompt: {
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.raised,
      minHeight: 48,
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderRadius: 16,
      justifyContent: "center",
    },
    heading: { fontSize: 18, fontWeight: "600", color: palette.text },
    input: {
      padding: 12,
      borderWidth: 1,
      borderColor: palette.primary,
      color: palette.text,
      borderRadius: 8,
    },
    button: { padding: 12, backgroundColor: palette.primary, borderRadius: 8 },
    white: { color: "white" },
  }),
);
