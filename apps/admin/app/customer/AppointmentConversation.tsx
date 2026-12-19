"use client";

import { useRef, useState } from "react";
import {
  appointmentMessaging,
  type MvpApiClient,
} from "@beauty-platform/types";

type Message = appointmentMessaging.ConversationMessage;

export function AppointmentConversation({
  api,
  actorId,
  businessId,
  appointmentId,
  conversationId,
  onRead,
  canSend,
  expertConsultation,
  busy,
  run,
}: {
  api: MvpApiClient;
  actorId: string;
  businessId: string;
  appointmentId?: string;
  conversationId?: string;
  onRead?: (count: number) => void;
  canSend: boolean;
  expertConsultation?: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [id, setId] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState("");
  const writeKey = useRef<string | null>(null);
  const client = appointmentMessaging.conversationClient(api, businessId);

  async function load(threadId: string, nextPage = 1) {
    const next = await client.read(threadId, nextPage);
    const incomingIds = next
      .filter((message) => message.senderUserId !== actorId)
      .map((message) => message.id);
    if (incomingIds.length) {
      try {
        const result = await client.markVisibleRead(threadId, incomingIds);
        onRead?.(result.readCount);
      } catch {
        setNotice("Okundu bilgisi güncellenemedi.");
      }
    }
    setHasMore(next.length === appointmentMessaging.pageSize);
    setPage(nextPage);
    if (nextPage === 1) {
      setMessages(next);
    } else {
      setMessages((prior) => {
        const seen = new Set(prior.map((message) => message.id));
        return [...prior, ...next.filter((message) => !seen.has(message.id))];
      });
    }
  }

  async function open() {
    const threadId =
      conversationId ??
      (appointmentId ? (await client.openAppointment(appointmentId)).id : null);
    if (!threadId) return;
    await load(threadId);
    setId(threadId);
  }

  async function send() {
    const text = body.trim();
    if (!canSend || !id || !text) return;
    writeKey.current ??= crypto.randomUUID();
    await client.send(id, text, writeKey.current);
    writeKey.current = null;
    setBody("");
    setNotice("Mesaj gönderildi.");
    await load(id);
  }

  async function report(messageId: string) {
    if (!window.confirm("Bu mesaj moderasyon ekibine bildirilsin mi?")) return;
    await client.report(id, messageId);
    setNotice("Şikâyet moderasyon ekibine iletildi.");
  }

  async function block(senderId: string) {
    if (
      !window.confirm("Bu katılımcıyla karşılıklı mesajlaşma engellensin mi?")
    )
      return;
    await client.block(id, senderId);
    setMessages((prior) =>
      prior.filter((message) => message.senderUserId !== senderId),
    );
    setNotice("Katılımcı engellendi.");
  }

  return (
    <section
      aria-label={expertConsultation ? "Uzman görüşmesi" : "Randevu mesajları"}
    >
      {notice && <p role="status">{notice}</p>}
      {!id ? (
        <button type="button" disabled={busy} onClick={() => void run(open)}>
          {canSend
            ? expertConsultation
              ? "Uzman değerlendirmesi görüşmesini aç"
              : "Randevu mesajlarını aç"
            : "Geçmiş mesajları aç"}
        </button>
      ) : (
        <>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => load(id))}
          >
            Mesajları yenile
          </button>
          {messages.length === 0 && <p>Bu konuşmada henüz mesaj yok.</p>}
          <ul>
            {messages.map((message) => (
              <li key={message.id}>
                <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                  {message.body}
                </p>
                {message.senderUserId !== actorId && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(() => report(message.id))}
                    >
                      Mesajı bildir
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void run(() => block(message.senderUserId))
                      }
                    >
                      Kullanıcıyı engelle
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
          {hasMore && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => load(id, page + 1))}
            >
              Daha eski mesajlar
            </button>
          )}
          {canSend && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void run(send);
              }}
            >
              <label>
                Mesaj yaz
                <textarea
                  value={body}
                  maxLength={5000}
                  disabled={busy}
                  onChange={(event) => {
                    writeKey.current = null;
                    setBody(event.target.value);
                  }}
                />
              </label>
              <button type="submit" disabled={busy || !body.trim()}>
                Mesajı gönder
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}
