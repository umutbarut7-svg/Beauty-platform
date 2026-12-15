import type { MvpApiClient } from "./mvp-client.js";

export type Conversation = {
  id: string;
  subject?: string | null;
  appointmentId?: string | null;
  unreadCount?: number;
  appointment?: { startsAt: string; service: { name: string } } | null;
};
export type ConversationMessage = {
  id: string;
  body: string;
  senderUserId: string;
};

export function conversationLabel(conversation: Conversation) {
  const appointment = conversation.appointment;
  if (appointment) {
    const date = new Date(appointment.startsAt);
    if (Number.isFinite(date.getTime())) {
      return `${appointment.service.name} · ${date.toLocaleString("tr-TR", {
        dateStyle: "short",
        timeStyle: "short",
      })}`;
    }
  }
  return conversation.subject || "Randevu konuşması";
}

export const pageSize = 25;

export function conversationClient(api: MvpApiClient, businessId: string) {
  const base = `/businesses/${encodeURIComponent(businessId)}/conversations`;
  const thread = (id: string) => `${base}/${encodeURIComponent(id)}`;

  return {
    list: () => api.request<Conversation[]>(base),
    openAppointment: (appointmentId: string) =>
      api.request<Conversation>(
        `${base}/appointments/${encodeURIComponent(appointmentId)}`,
        "POST",
      ),
    read: (id: string, page = 1) =>
      api.request<ConversationMessage[]>(
        `${thread(id)}/messages?page=${page}&limit=${pageSize}`,
      ),
    markVisibleRead: (id: string, messageIds: string[]) =>
      api.request<{ readCount: number }>(
        `${thread(id)}/messages/read-visible`,
        "POST",
        {
          messageIds,
        },
      ),
    send: (id: string, body: string, idempotencyKey: string) =>
      api.request(`${thread(id)}/messages`, "POST", { body, idempotencyKey }),
    report: (id: string, messageId: string) =>
      api.request(
        `${thread(id)}/messages/${encodeURIComponent(messageId)}/report`,
        "POST",
        { reason: "INAPPROPRIATE" },
      ),
    block: (id: string, senderId: string) =>
      api.request(
        `${thread(id)}/participants/${encodeURIComponent(senderId)}/block`,
        "POST",
      ),
  };
}
