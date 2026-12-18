/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EXPERT_CONSULTATION_NOTE } from "@beauty-platform/types";
import { MessagingService } from "./messaging.service.js";
const user: any = { id: "u", role: "STAFF" };
function fixture(member = true, blocked = false, appointment = false) {
  const messages: any[] = [];
  const alerts = vi.fn();
  const preferences = vi.fn().mockResolvedValue([]);
  const archive = vi.fn();
  const receipts = vi.fn().mockResolvedValue({ count: 1 });
  const list = vi.fn().mockResolvedValue([]);
  const conversation = {
    id: "c",
    status: "ACTIVE",
    appointmentId: appointment ? "a" : null,
  };
  const tx: any = {
    $queryRaw: async () => [],
    businessMember: {
      count: async () => 2,
      findUnique: async () => ({ id: "member" }),
    },
    notificationPreference: { findMany: preferences },
    notification: { createMany: alerts, updateMany: archive },
    messageReceipt: { updateMany: receipts },
    auditLog: { create: vi.fn() },
    appointment: {
      findFirst: async () => ({
        status: "CONFIRMED",
        customer: { user: { id: "v", accountDeletedAt: null } },
        staffMember: { userId: "u" },
        staff: null,
      }),
    },
    communicationBlock: {
      findFirst: async () => (blocked ? { blockerUserId: "v" } : null),
      findMany: async () => [],
      createMany: async () => ({ count: 1 }),
    },
    conversation: {
      create: async () => ({ id: "c" }),
      update: async () => ({}),
    },
    conversationParticipant: {
      findFirst: async () => (member ? { conversation } : null),
      findMany: async () => [{ userId: "u" }, { userId: "v" }],
    },
    message: {
      findUnique: async () => messages[0] ?? null,
      create: async ({ data }: any) => {
        const message = { id: "m", ...data, receipts: data.receipts.create };
        messages.push(message);
        return message;
      },
    },
  };
  const db: any = {
    businessMember: { count: async () => 2 },
    communicationBlock: { findMany: async () => [] },
    $transaction: async (fn: any) => fn(tx),
    conversationParticipant: {
      findFirst: async () => (member ? { conversation } : null),
    },
    conversation: { findMany: list },
    message: {
      findMany: async () => messages,
      findFirst: async () => ({ id: "m", senderUserId: "v" }),
    },
    messageReceipt: { updateMany: async () => ({ count: 1 }) },
  };
  const service = new MessagingService(db, {
    assertBusinessAccess: async (_: unknown, businessId: string) => {
      if (businessId !== "b")
        throw new ForbiddenException("Business access denied");
    },
  } as any);
  return Object.assign(service, {
    alerts,
    preferences,
    archive,
    receipts,
    listQuery: list,
  });
}
afterEach(() => vi.unstubAllEnvs());

describe("MessagingService", () => {
  it("creates messages with recipient receipts and read state", async () => {
    const service = fixture();
    expect(
      (
        await service.send(user, "b", "c", {
          body: "hello",
          idempotencyKey: "k",
        })
      ).receipts,
    ).toHaveLength(1);
    expect(await service.markRead(user, "b", "c", "m")).toEqual({ read: true });
  });
  it("denies non-participants", async () => {
    await expect(fixture(false).detail(user, "b", "c")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it("denies cross-tenant conversation access", async () => {
    await expect(fixture().detail(user, "other", "c")).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
  it("rejects sending when a participant relationship is blocked", async () => {
    await expect(
      fixture(true, true).send(user, "b", "c", {
        body: "hello",
        idempotencyKey: "k",
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("rejects filtered text after Unicode normalization", async () => {
    vi.stubEnv("ORZELL_MESSAGE_BLOCKED_PHRASES", "blocked demo phrase");
    await expect(
      fixture().send(user, "b", "c", {
        body: "ＢＬＯＣＫＥＤ demo phrase",
        idempotencyKey: "k",
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("persists one generic appointment alert and safely replays the same message", async () => {
    vi.stubEnv("ORZELL_APPOINTMENT_MESSAGING_ENABLED", "true");
    const service = fixture(true, false, true);
    const dto = { body: "sensitive message", idempotencyKey: "k" };
    const message = await service.send(user, "b", "c", dto);
    expect(await service.send(user, "b", "c", dto)).toEqual(message);
    expect(service.alerts).toHaveBeenCalledExactlyOnceWith({
      data: [
        expect.objectContaining({
          businessId: "b",
          appointmentId: "a",
          messageId: "m",
          userId: "v",
          channel: "IN_APP",
          metadata: {},
        }),
      ],
    });
    expect(JSON.stringify(service.alerts.mock.calls)).not.toContain(dto.body);
    await expect(
      service.send(user, "b", "c", { ...dto, body: "different" }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it("respects opted-out in-app notification recipients", async () => {
    vi.stubEnv("ORZELL_APPOINTMENT_MESSAGING_ENABLED", "true");
    const service = fixture(true, false, true);
    service.preferences.mockResolvedValue([{ scopeKey: "user:v" }]);
    await service.send(user, "b", "c", { body: "hello", idempotencyKey: "k" });
    expect(service.alerts).not.toHaveBeenCalled();
  });

  it("updates only visible receipts and the recipient's own matching alerts", async () => {
    const service = fixture();
    expect(await service.markVisibleRead(user, "b", "c", ["m"])).toEqual({
      readCount: 1,
    });
    const message = {
      businessId: "b",
      conversationId: "c",
      id: { in: ["m"] },
      hiddenAt: null,
      sender: { accountDeletedAt: null },
      senderUserId: { not: user.id, notIn: [] },
    };
    expect(service.receipts).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: user.id, readAt: null, message },
      }),
    );
    expect(service.archive).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId: "b",
          userId: user.id,
          readAt: null,
          archivedAt: null,
          message,
        },
      }),
    );
  });

  it("archives only the alerts exchanged by the two blocked participants", async () => {
    const service = fixture();
    await expect(service.blockPeer(user, "b", "c", "v")).resolves.toEqual({
      blocked: true,
    });
    expect(service.archive).toHaveBeenCalledExactlyOnceWith({
      where: {
        businessId: "b",
        archivedAt: null,
        OR: [
          { userId: "u", message: { senderUserId: "v" } },
          { userId: "v", message: { senderUserId: "u" } },
        ],
      },
      data: { archivedAt: expect.any(Date) },
    });
  });

  it("projects the appointment lifecycle and fixed consultation request without exposing the customer's raw note", async () => {
    vi.stubEnv("ORZELL_APPOINTMENT_MESSAGING_ENABLED", "true");
    const service = fixture();
    const appointment = {
      startsAt: new Date("2030-01-07T10:00:00Z"),
      status: "CONFIRMED",
      service: { name: "Synthetic service" },
    };
    service.listQuery.mockResolvedValue([
      {
        id: "consultation",
        status: "ACTIVE",
        appointmentId: "a",
        appointment: { ...appointment, customerNote: EXPERT_CONSULTATION_NOTE },
        _count: { messages: 1 },
      },
      {
        id: "ordinary",
        status: "ACTIVE",
        appointmentId: "b",
        appointment: {
          ...appointment,
          status: "CANCELLED",
          customerNote: "private note",
        },
        _count: { messages: 0 },
      },
    ]);
    expect(await service.list(user, "b")).toEqual([
      {
        id: "consultation",
        status: "ACTIVE",
        appointmentId: "a",
        appointment: { ...appointment, requestsExpertConsultation: true },
        unreadCount: 1,
      },
      {
        id: "ordinary",
        status: "ACTIVE",
        appointmentId: "b",
        appointment: { ...appointment, status: "CANCELLED" },
        unreadCount: 0,
      },
    ]);
  });

  it("counts only the current participant's visible unread receipts", async () => {
    vi.stubEnv("ORZELL_APPOINTMENT_MESSAGING_ENABLED", "false");
    const service = fixture();
    service.listQuery.mockResolvedValue([{ id: "c", _count: { messages: 2 } }]);
    expect(await service.list(user, "b")).toEqual([
      { id: "c", unreadCount: 2 },
    ]);
    expect(service.listQuery).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId: "b",
          appointmentId: null,
        }),
        include: expect.objectContaining({
          _count: {
            select: {
              messages: {
                where: {
                  hiddenAt: null,
                  sender: { accountDeletedAt: null },
                  senderUserId: { notIn: [] },
                  receipts: { some: { userId: "u", readAt: null } },
                },
              },
            },
          },
        }),
      }),
    );
  });

  it("keeps moderation evidence inaccessible to ordinary staff", async () => {
    await expect(
      fixture().listReports(user, "b", { page: 1, limit: 50 }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});
