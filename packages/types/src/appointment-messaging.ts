import type { MvpApiClient } from "./mvp-client.js";

export type Conversation = {
  id: string;
  subject?: string | null;
  status?: string;
  appointmentId?: string | null;
  unreadCount?: number;
  appointment?: {
    startsAt: string;
    status?: string;
    service: { name: string };
    requestsExpertConsultation?: true;
  } | null;
};
export type ConversationMessage = {
  id: string;
  body: string;
  senderUserId: string;
};

/** Server and clients use the same allowed lifecycle; missing data fails closed. */
export function canSendForAppointment(status: unknown): boolean {
  return ["CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"].some(
    (allowed) => allowed === status,
  );
}

export function canSendInConversation(conversation: Conversation): boolean {
  return (
    conversation.status === "ACTIVE" &&
    (!conversation.appointmentId ||
      canSendForAppointment(conversation.appointment?.status))
  );
}

export function conversationLabel(conversation: Conversation) {
  const appointment = conversation.appointment;
  if (appointment) {
    const date = new Date(appointment.startsAt);
    if (Number.isFinite(date.getTime())) {
      return [
        appointment.service.name,
        date.toLocaleString("tr-TR", {
          dateStyle: "short",
          timeStyle: "short",
        }),
        ...(appointment.requestsExpertConsultation === true
          ? ["Uzman değerlendirmesi talebi"]
          : []),
      ].join(" · ");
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
