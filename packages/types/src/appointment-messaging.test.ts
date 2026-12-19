import { describe, expect, it } from "vitest";
import {
  canSendForAppointment,
  canSendInConversation,
  conversationLabel,
  type Conversation,
} from "./appointment-messaging.js";

describe("appointment consultation message lifecycle", () => {
  it("allows messaging only in the existing server-approved lifecycle", () => {
    for (const status of [
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
    ])
      expect(canSendForAppointment(status)).toBe(true);
    for (const status of [
      "PENDING",
      "CANCELLED",
      "NO_SHOW",
      "UNKNOWN",
      undefined,
      null,
    ])
      expect(canSendForAppointment(status)).toBe(false);
  });

  it("keeps closed and unknown business conversation states read-only", () => {
    const thread: Conversation = {
      id: "thread",
      status: "ACTIVE",
      appointmentId: "appointment",
      appointment: {
        startsAt: "2030-01-07T10:00:00Z",
        status: "CONFIRMED",
        service: { name: "Saç tasarımı" },
        requestsExpertConsultation: true,
      },
    };
    expect(canSendInConversation(thread)).toBe(true);
    expect(conversationLabel(thread)).toContain("Uzman değerlendirmesi talebi");
    expect(conversationLabel(thread)).not.toContain("Uzman onayı");
    expect(canSendInConversation({ ...thread, status: "ARCHIVED" })).toBe(
      false,
    );
    expect(canSendInConversation({ ...thread, appointment: null })).toBe(false);
    expect(
      canSendInConversation({
        ...thread,
        appointment: { ...thread.appointment!, status: "CANCELLED" },
      }),
    ).toBe(false);
    expect(canSendInConversation({ id: "internal", status: "ACTIVE" })).toBe(
      true,
    );
    expect(canSendInConversation({ id: "unknown" })).toBe(false);
  });
});
