import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import {
  appointmentMessaging,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text } from "./ui";
import { ExpertReviewPanel } from "./ExpertReviewPanel";

type Props = {
  api: MvpApiClient;
  businessId: string;
  actorId: string;
  appointmentId?: string;
  canSend?: boolean;
  expertConsultation?: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};

type Thread = appointmentMessaging.Conversation;
type Message = appointmentMessaging.ConversationMessage;
type SafetyAction = {
  kind: "report" | "block";
  message: Message;
};

export function ConversationSafety({
  api,
  businessId,
  actorId,
  appointmentId,
  canSend,
  expertConsultation,
  busy,
  run,
}: Props) {
  const client = appointmentMessaging.conversationClient(api, businessId);
  const [threads, setThreads] = useState<Thread[]>([]);
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const [action, setAction] = useState<SafetyAction | null>(null);
  const writeKey = useRef<string | null>(null);
  const editable =
    !!thread &&
    (appointmentId
      ? canSend === true
      : appointmentMessaging.canSendInConversation(thread));

  async function readMessages(id: string, nextPage = 1) {
    const next = await client.read(id, nextPage);
    const incomingIds = next
      .filter((message) => message.senderUserId !== actorId)
      .map((message) => message.id);
    if (incomingIds.length) {
      try {
        const { readCount } = await client.markVisibleRead(id, incomingIds);
        setThreads((current) =>
          current.map((item) =>
            item.id === id
              ? {
                  ...item,
                  unreadCount: Math.max(0, (item.unreadCount ?? 0) - readCount),
                }
              : item,
          ),
        );
      } catch {
        setNotice("Okundu bilgisi güncellenemedi.");
      }
    }
    setPage(nextPage);
    setHasMore(next.length === appointmentMessaging.pageSize);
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
      await select(await client.openAppointment(appointmentId));
    } else {
      const next = await client.list();
      setThreads(next);
      setThread((current) =>
        current ? (next.find((item) => item.id === current.id) ?? null) : null,
      );
    }
  }

  async function send() {
    const text = body.trim();
    if (!thread || !editable || !text) return;
    writeKey.current ??= `chat-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2)}`;
    await client.send(thread.id, text, writeKey.current);
    writeKey.current = null;
    setBody("");
    setNotice("Mesaj gönderildi.");
    await readMessages(thread.id);
  }

  async function confirmAction(current: SafetyAction, id: string) {
    const senderId = current.message.senderUserId;
    if (current.kind === "report") {
      await client.report(id, current.message.id);
      setNotice("Şikâyet moderasyon ekibine iletildi.");
    } else {
      await client.block(id, senderId);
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
      <Text accessibilityRole="header">
        {expertConsultation ? "Uzman görüşmesi" : "Mesajlar"}
      </Text>
      {button(
        appointmentId
          ? canSend
            ? expertConsultation
              ? "Uzmanla değerlendirmeyi görüş"
              : "Randevu mesajlarını aç"
            : "Geçmiş mesajları aç"
          : "Konuşmaları yükle",
        open,
      )}
      {threads.map((item) => (
        <View key={item.id}>
          {button(
            appointmentMessaging.conversationLabel(item) +
              (item.unreadCount ? ` · ${item.unreadCount} okunmamış` : ""),
            () => select(item),
          )}
        </View>
      ))}
      {notice && <Text accessibilityLiveRegion="polite">{notice}</Text>}
      {thread && (
        <>
          {!appointmentId && thread.appointmentId && editable && (
            <ExpertReviewPanel
              key={JSON.stringify([actorId, businessId, thread.appointmentId])}
              mode="expert"
              api={api}
              businessId={businessId}
              appointmentId={thread.appointmentId}
              busy={busy}
              run={run}
            />
          )}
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
          {editable && (
            <>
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
        </>
      )}
    </View>
  );
}
