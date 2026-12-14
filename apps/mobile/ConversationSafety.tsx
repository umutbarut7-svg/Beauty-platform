import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { AppText as Text } from "./ui";

type Props = {
  api: MvpApiClient;
  businessId: string;
  actorId: string;
  appointmentId?: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

type Thread = { id: string; subject?: string | null };
type Message = { id: string; body: string; senderUserId: string };
type SafetyAction = {
  kind: "report" | "block";
  message: Message;
};

export function ConversationSafety({
  api,
  businessId,
  actorId,
  appointmentId,
  busy,
  run,
}: Props) {
  const base = `/businesses/${encodeURIComponent(businessId)}/conversations`;
  const [threads, setThreads] = useState<Thread[]>([]);
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const [action, setAction] = useState<SafetyAction | null>(null);
  const writeKey = useRef<string | null>(null);

  function threadPath(id: string) {
    return `${base}/${encodeURIComponent(id)}`;
  }

  async function readMessages(id: string, nextPage = 1) {
    const path = `${threadPath(id)}/messages?page=${nextPage}&limit=25`;
    const next = await api.request<Message[]>(path);
    setPage(nextPage);
    setHasMore(next.length === 25);
    if (nextPage === 1) {
      setMessages(next);
    } else {
      setMessages((current) => {
        const seen = new Set(current.map((message) => message.id));
        return [...current, ...next.filter((message) => !seen.has(message.id))];
      });
    }
  }

  async function select(value: Thread) {
    setThread(null);
    setMessages([]);
    setAction(null);
    setBody("");
    setNotice("");
    writeKey.current = null;
    await readMessages(value.id);
    setThread(value);
  }

  async function open() {
    if (appointmentId) {
      const path = `${base}/appointments/${encodeURIComponent(appointmentId)}`;
      await select(await api.request<Thread>(path, "POST"));
    } else {
      setThreads(await api.request<Thread[]>(base));
    }
  }

  async function send() {
    const text = body.trim();
    if (!thread || !text) return;
    writeKey.current ??= `chat-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;
    await api.request(`${threadPath(thread.id)}/messages`, "POST", {
      body: text,
      idempotencyKey: writeKey.current,
    });
    writeKey.current = null;
    setBody("");
    setNotice("Mesaj gönderildi.");
    await readMessages(thread.id);
  }

  async function confirmAction(current: SafetyAction, id: string) {
    const messageId = encodeURIComponent(current.message.id);
    const senderId = current.message.senderUserId;
    const sender = encodeURIComponent(senderId);
    const path = threadPath(id);
    if (current.kind === "report") {
      await api.request(`${path}/messages/${messageId}/report`, "POST", {
        reason: "INAPPROPRIATE",
      });
      setNotice("Şikâyet moderasyon ekibine iletildi.");
    } else {
      await api.request(`${path}/participants/${sender}/block`, "POST");
      setMessages((currentMessages) =>
        currentMessages.filter((message) => message.senderUserId !== senderId),
      );
      setNotice("Kullanıcı engellendi.");
    }
    setAction(null);
  }

  function button(label: string, task: () => Promise<void>) {
    return (
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void run(task)}
      >
        <Text>{label}</Text>
      </Pressable>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      <Text accessibilityRole="header">Mesajlar</Text>
      {button(
        appointmentId ? "Randevu mesajlarını aç" : "Konuşmaları yükle",
        open,
      )}
      {threads.map((item) => (
        <View key={item.id}>
          {button(item.subject || "Randevu konuşması", () => select(item))}
        </View>
      ))}
      {notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {thread && (
        <>
          {button("Mesajları yenile", () => readMessages(thread.id))}
          {messages.map((message) => (
            <View key={message.id} style={{ gap: 6 }}>
              <Text>
                {message.senderUserId === actorId ? "Sen" : "Katılımcı"}
              </Text>
              <Text>{message.body}</Text>
              {message.senderUserId !== actorId && (
                <>
                  {button("Mesajı bildir", async () =>
                    setAction({ kind: "report", message }),
                  )}
                  {button("Kullanıcıyı engelle", async () =>
                    setAction({ kind: "block", message }),
                  )}
                </>
              )}
              {action?.message.id === message.id && (
                <>
                  <Text>
                    {action.kind === "report"
                      ? "Bu mesaj moderasyon ekibine gönderilecek."
                      : "Engellediğin kullanıcıyla karşılıklı mesaj durur."}
                  </Text>
                  {button("Onayla", () => confirmAction(action, thread.id))}
                  {button("Vazgeç", async () => setAction(null))}
                </>
              )}
            </View>
          ))}
          {hasMore &&
            button("Eski mesajları göster", () =>
              readMessages(thread.id, page + 1),
            )}
          <TextInput
            accessibilityLabel="Mesaj metni"
            placeholder="Mesaj yaz"
            multiline
            maxLength={5000}
            editable={!busy}
            value={body}
            onChangeText={(next) => {
              writeKey.current = null;
              setBody(next);
            }}
          />
          {body.trim() && button("Mesajı gönder", send)}
        </>
      )}
    </View>
  );
}
