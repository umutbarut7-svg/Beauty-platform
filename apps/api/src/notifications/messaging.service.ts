/* eslint-disable @typescript-eslint/consistent-type-imports */
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import {
  appointmentMessaging,
  expertConsultationFields,
} from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import {
  appointmentMessagingEnabled,
  assignedAppointmentStaff,
  conversationAudience,
} from "./appointment-message-access.js";
import type {
  CreateConversationDto,
  MessageListQueryDto,
  SendMessageDto,
  ReportMessageDto,
  ReviewMessageReportDto,
} from "./messaging.dto.js";
@Injectable()
export class MessagingService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}
  private lock(tx: Prisma.TransactionClient, businessId: string) {
    const key = `message-safety:${businessId}`;
    return tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
  }

  private async blockedSenders(userId: string, businessId: string) {
    const blocks = await this.db.communicationBlock.findMany({
      where: { businessId, blockerUserId: userId },
      select: { blockedUserId: true },
    });
    return blocks.map(({ blockedUserId }) => blockedUserId);
  }

  async create(u: AuthenticatedUser, b: string, d: CreateConversationDto) {
    await this.permissions.assertBusinessAccess(u, b, "communication:write");
    if (d.subject !== undefined) assertMessageText(d.subject);
    const ids = [...new Set([u.id, ...d.participantUserIds])];
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, b);
      const count = await tx.businessMember.count({
        where: { businessId: b, userId: { in: ids } },
      });
      if (count !== ids.length)
        throw new BadRequestException(
          "All participants must belong to this business",
        );
      const blocked = await tx.communicationBlock.findFirst({
        where: {
          businessId: b,
          blockerUserId: { in: ids },
          blockedUserId: { in: ids },
        },
        select: { blockerUserId: true },
      });
      if (blocked) throw new ForbiddenException("Conversation unavailable");
      return tx.conversation.create({
        data: {
          businessId: b,
          subject: d.subject?.trim(),
          participants: {
            create: ids.map((userId) => ({ businessId: b, userId })),
          },
        },
        include: { participants: { select: { userId: true, joinedAt: true } } },
      });
    });
  }
  async openAppointment(
    u: AuthenticatedUser,
    b: string,
    appointmentId: string,
  ) {
    if (u.role !== "CUSTOMER" || !appointmentMessagingEnabled())
      throw new NotFoundException("Appointment messaging is unavailable");

    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, b);
      const appointment = await tx.appointment.findFirst({
        where: {
          id: appointmentId,
          businessId: b,
          customer: { userId: u.id },
          business: { status: "ACTIVE" },
        },
        select: {
          status: true,
          staffMember: { select: { userId: true } },
          staff: { select: { userId: true, isActive: true } },
        },
      });
      if (!appointment)
        throw new NotFoundException("Appointment messaging is unavailable");

      const existing = await tx.conversation.findUnique({
        where: { businessId_appointmentId: { businessId: b, appointmentId } },
        select: { id: true },
      });
      if (existing) {
        await this.participant(b, existing.id, u.id, tx);
        return existing;
      }

      const peerId = assignedAppointmentStaff(appointment);
      if (
        !peerId ||
        peerId === u.id ||
        !appointmentMessaging.canSendForAppointment(appointment.status)
      )
        throw new NotFoundException("Appointment messaging is unavailable");
      const peer = await tx.businessMember.findUnique({
        where: { userId_businessId: { userId: peerId, businessId: b } },
        select: { user: { select: { accountDeletedAt: true } } },
      });
      if (!peer || peer.user.accountDeletedAt)
        throw new NotFoundException("Appointment messaging is unavailable");

      const blocked = await tx.communicationBlock.findFirst({
        where: {
          businessId: b,
          blockerUserId: { in: [u.id, peerId] },
          blockedUserId: { in: [u.id, peerId] },
        },
        select: { blockerUserId: true },
      });
      if (blocked) throw new ForbiddenException("Conversation unavailable");
      return tx.conversation.create({
        data: {
          businessId: b,
          appointmentId,
          participants: {
            create: [u.id, peerId].map((userId) => ({ businessId: b, userId })),
          },
        },
        select: { id: true },
      });
    });
  }

  private async assertAudience(
    u: AuthenticatedUser,
    b: string,
    c: string,
    action: "communication:read" | "communication:write",
  ) {
    if (u.role !== "CUSTOMER") {
      await this.permissions.assertBusinessAccess(u, b, action);
      return;
    }
    if (!appointmentMessagingEnabled())
      throw new ForbiddenException("Conversation access denied");
    const appointment = await this.db.appointment.findFirst({
      where: {
        businessId: b,
        customer: { userId: u.id },
        conversation: { id: c },
      },
      select: { id: true },
    });
    if (!appointment)
      throw new ForbiddenException("Conversation access denied");
  }

  async list(u: AuthenticatedUser, b: string) {
    await this.permissions.assertBusinessAccess(u, b, "communication:read");
    const blockedSenders = await this.blockedSenders(u.id, b);
    const visible: Prisma.MessageWhereInput = {
      hiddenAt: null,
      sender: { accountDeletedAt: null },
      senderUserId: { notIn: blockedSenders },
    };
    const rows = await this.db.conversation.findMany({
      where: {
        businessId: b,
        ...conversationAudience(u.id),
        participants: { some: { userId: u.id, leftAt: null } },
      },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      include: {
        participants: { select: { userId: true } },
        appointment: {
          select: {
            startsAt: true,
            status: true,
            customerNote: true,
            service: { select: { name: true } },
          },
        },
        messages: {
          where: visible,
          take: 1,
          orderBy: { createdAt: "desc" },
        },
        _count: {
          select: {
            messages: {
              where: {
                ...visible,
                receipts: { some: { userId: u.id, readAt: null } },
              },
            },
          },
        },
      },
    });
    return rows.map(
      ({ _count, appointment, ...conversation }: (typeof rows)[number]) => ({
        ...conversation,
        ...(appointment === undefined
          ? {}
          : {
              appointment: appointment
                ? {
                    startsAt: appointment.startsAt,
                    status: appointment.status,
                    service: { name: appointment.service.name },
                    ...expertConsultationFields(appointment.customerNote),
                  }
                : null,
            }),
        unreadCount: _count.messages,
      }),
    );
  }

  async detail(u: AuthenticatedUser, b: string, id: string) {
    await this.assertAudience(u, b, id, "communication:read");
    await this.participant(b, id, u.id);
    return this.db.conversation.findFirst({
      where: { businessId: b, id },
      include: {
        participants: {
          select: { userId: true, joinedAt: true, leftAt: true },
        },
      },
    });
  }
  async messages(
    u: AuthenticatedUser,
    b: string,
    id: string,
    q: MessageListQueryDto,
  ) {
    await this.assertAudience(u, b, id, "communication:read");
    await this.participant(b, id, u.id);
    const blockedSenders = await this.blockedSenders(u.id, b);
    return this.db.message.findMany({
      where: {
        businessId: b,
        conversationId: id,
        hiddenAt: null,
        sender: { accountDeletedAt: null },
        senderUserId: { notIn: blockedSenders },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
      include: {
        receipts: { select: { userId: true, deliveredAt: true, readAt: true } },
      },
    });
  }
  async send(u: AuthenticatedUser, b: string, id: string, d: SendMessageDto) {
    await this.assertAudience(u, b, id, "communication:write");
    const body = d.body.trim();
    assertMessageText(body);
    const db = this.db;
    try {
      return await db.$transaction(async (tx: Prisma.TransactionClient) => {
        await this.lock(tx, b);
        const conversation = await this.participant(b, id, u.id, tx);
        if (conversation.status !== "ACTIVE")
          throw new ConflictException("Conversation is not active");
        let assignedPeerId: string | null = null;
        let customerUserId: string | null = null;
        if (conversation.appointmentId) {
          if (!appointmentMessagingEnabled())
            throw new ForbiddenException("Conversation unavailable");
          await tx.$queryRaw`SELECT id FROM "Appointment" WHERE id = ${conversation.appointmentId} AND "businessId" = ${b} FOR UPDATE`;
          const appointment = await tx.appointment.findFirst({
            where: {
              businessId: b,
              id: conversation.appointmentId,
              business: { status: "ACTIVE" },
            },
            select: {
              status: true,
              customer: {
                select: {
                  user: { select: { id: true, accountDeletedAt: true } },
                },
              },
              staffMember: { select: { userId: true } },
              staff: { select: { userId: true, isActive: true } },
            },
          });
          assignedPeerId = appointment && assignedAppointmentStaff(appointment);
          const customerUser = appointment?.customer?.user;
          customerUserId =
            customerUser && !customerUser.accountDeletedAt
              ? customerUser.id
              : null;
          if (
            !appointment ||
            !assignedPeerId ||
            !customerUserId ||
            !appointmentMessaging.canSendForAppointment(appointment.status)
          )
            throw new ConflictException("Appointment messaging is unavailable");
        }
        const participants = await tx.conversationParticipant.findMany({
          where: {
            businessId: b,
            conversationId: id,
            leftAt: null,
            user: { accountDeletedAt: null },
          },
          select: { userId: true },
        });
        if (
          assignedPeerId &&
          (!participants.some(({ userId }) => userId === assignedPeerId) ||
            !participants.some(({ userId }) => userId === customerUserId) ||
            participants.length !== 2 ||
            !(await tx.businessMember.findUnique({
              where: {
                userId_businessId: { userId: assignedPeerId, businessId: b },
              },
              select: { id: true },
            })))
        )
          throw new ConflictException("The appointment assignment changed");
        const peerIds = participants
          .map(({ userId }) => userId)
          .filter((userId) => userId !== u.id);
        const blocked = await tx.communicationBlock.findFirst({
          where: {
            businessId: b,
            OR: [
              { blockerUserId: u.id, blockedUserId: { in: peerIds } },
              { blockedUserId: u.id, blockerUserId: { in: peerIds } },
            ],
          },
          select: { blockerUserId: true },
        });
        if (blocked) throw new ForbiddenException("Conversation unavailable");
        const existing = await tx.message.findUnique({
          where: {
            businessId_idempotencyKey: {
              businessId: b,
              idempotencyKey: d.idempotencyKey,
            },
          },
          include: { receipts: true },
        });
        if (existing) {
          if (
            existing.conversationId !== id ||
            existing.senderUserId !== u.id ||
            existing.body !== body ||
            existing.hiddenAt
          )
            throw new ConflictException(
              "Message idempotency key already exists",
            );
          return existing;
        }
        const message = await tx.message.create({
          data: {
            businessId: b,
            conversationId: id,
            senderUserId: u.id,
            body,
            idempotencyKey: d.idempotencyKey,
            receipts: {
              create: peerIds.map((userId) => ({
                conversationId: id,
                userId,
                deliveredAt: new Date(),
              })),
            },
          },
          include: { receipts: true },
        });
        if (conversation.appointmentId) {
          await this.createAppointmentAlerts(
            tx,
            b,
            conversation.appointmentId,
            message.id,
            peerIds,
          );
        }
        await tx.conversation.update({
          where: { id },
          data: { updatedAt: new Date() },
        });
        return message;
      });
    } catch (e) {
      if ((e as any)?.code === "P2002")
        throw new ConflictException("Message idempotency key already exists");
      throw e;
    }
  }
  private async createAppointmentAlerts(
    tx: Prisma.TransactionClient,
    businessId: string,
    appointmentId: string,
    messageId: string,
    recipientIds: string[],
  ) {
    const preferences = await tx.notificationPreference.findMany({
      where: {
        businessId,
        scopeKey: { in: recipientIds.map((id) => `user:${id}`) },
        channel: "IN_APP",
        category: "SYSTEM",
        transactionalEnabled: false,
      },
      select: { scopeKey: true },
    });
    const muted = new Set(preferences.map(({ scopeKey }) => scopeKey));
    const data = recipientIds
      .filter((id) => !muted.has(`user:${id}`))
      .map((userId) => ({
        businessId,
        appointmentId,
        messageId,
        userId,
        recipient: userId,
        channel: "IN_APP" as const,
        status: "DELIVERED" as const,
        subject: "Yeni randevu mesajı",
        body: "Mesajı randevular bölümündeki konuşmadan görüntüleyebilirsin.",
        idempotencyKey: `appointment-message:${messageId}:${userId}`,
        metadata: {},
      }));
    if (data.length) await tx.notification.createMany({ data });
  }

  async markVisibleRead(
    u: AuthenticatedUser,
    b: string,
    conversationId: string,
    messageIds: string[],
  ) {
    await this.assertAudience(u, b, conversationId, "communication:read");
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, b);
      await this.participant(b, conversationId, u.id, tx);
      const blocks = await tx.communicationBlock.findMany({
        where: { businessId: b, blockerUserId: u.id },
        select: { blockedUserId: true },
      });
      const message: Prisma.MessageWhereInput = {
        businessId: b,
        conversationId,
        id: { in: messageIds },
        hiddenAt: null,
        sender: { accountDeletedAt: null },
        senderUserId: {
          not: u.id,
          notIn: blocks.map((block) => block.blockedUserId),
        },
      };
      const now = new Date();
      const updated = await tx.messageReceipt.updateMany({
        where: { userId: u.id, readAt: null, message },
        data: { readAt: now },
      });
      await tx.notification.updateMany({
        where: {
          businessId: b,
          userId: u.id,
          readAt: null,
          archivedAt: null,
          message,
        },
        data: { readAt: now },
      });
      return { readCount: updated.count };
    });
  }

  async markRead(
    u: AuthenticatedUser,
    b: string,
    conversationId: string,
    messageId: string,
  ) {
    await this.assertAudience(u, b, conversationId, "communication:read");
    await this.participant(b, conversationId, u.id);
    const blockedSenders = await this.blockedSenders(u.id, b);
    const m = await this.db.message.findFirst({
      where: {
        id: messageId,
        businessId: b,
        conversationId,
        hiddenAt: null,
        sender: { accountDeletedAt: null },
        senderUserId: { notIn: blockedSenders },
      },
    });
    if (!m) throw new NotFoundException("Message not found");
    if (m.senderUserId === u.id)
      throw new BadRequestException("Sender cannot mark own message receipt");
    const receipt = await this.db.messageReceipt.updateMany({
      where: { messageId, userId: u.id, readAt: null },
      data: { readAt: new Date() },
    });
    if (!receipt.count)
      throw new ConflictException(
        "Message is already read or receipt is missing",
      );
    return { read: true };
  }
  async blockPeer(
    u: AuthenticatedUser,
    b: string,
    conversationId: string,
    peerId: string,
  ) {
    await this.assertAudience(u, b, conversationId, "communication:read");
    if (peerId === u.id) throw new BadRequestException("Invalid participant");
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, b);
      await this.participant(b, conversationId, u.id, tx);
      await this.participant(b, conversationId, peerId, tx);
      const data = {
        businessId: b,
        blockerUserId: u.id,
        blockedUserId: peerId,
      };
      const result = await tx.communicationBlock.createMany({
        data,
        skipDuplicates: true,
      });
      if (result.count) {
        await tx.notification.updateMany({
          where: {
            businessId: b,
            archivedAt: null,
            OR: [
              { userId: u.id, message: { senderUserId: peerId } },
              { userId: peerId, message: { senderUserId: u.id } },
            ],
          },
          data: { archivedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            businessId: b,
            actorId: u.id,
            actorType: "USER",
            action: "COMMUNICATION_PEER_BLOCKED",
            resourceType: "Conversation",
            resourceId: conversationId,
            result: "SUCCEEDED",
          },
        });
      }
      return { blocked: true };
    });
  }

  async report(
    u: AuthenticatedUser,
    b: string,
    conversationId: string,
    messageId: string,
    dto: ReportMessageDto,
  ) {
    await this.assertAudience(u, b, conversationId, "communication:read");
    await this.participant(b, conversationId, u.id);
    const message = await this.db.message.findFirst({
      where: {
        businessId: b,
        conversationId,
        id: messageId,
        senderUserId: { not: u.id },
      },
      select: { id: true },
    });
    if (!message) throw new NotFoundException("Reportable message not found");
    const key = { businessId: b, messageId, reporterUserId: u.id };
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, b);
      const existing = await tx.messageReport.findUnique({
        where: { businessId_messageId_reporterUserId: key },
        select: { id: true, createdAt: true },
      });
      if (existing) return existing;
      const report = await tx.messageReport.create({
        data: { ...key, reason: dto.reason },
        select: { id: true, createdAt: true },
      });
      await tx.auditLog.create({
        data: {
          businessId: b,
          actorId: u.id,
          actorType: "USER",
          action: "MESSAGE_REPORTED",
          resourceType: "MessageReport",
          resourceId: report.id,
          result: "SUCCEEDED",
        },
      });
      return report;
    });
  }

  async listReports(u: AuthenticatedUser, b: string, q: MessageListQueryDto) {
    this.requireModerator(u);
    return this.db.messageReport.findMany({
      where: { businessId: b, reviewedAt: null },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
      select: {
        id: true,
        reason: true,
        createdAt: true,
        message: { select: { id: true, body: true, hiddenAt: true } },
      },
    });
  }

  async reviewReport(
    u: AuthenticatedUser,
    b: string,
    reportId: string,
    dto: ReviewMessageReportDto,
  ) {
    this.requireModerator(u);
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.lock(tx, b);
      const report = await tx.messageReport.findFirst({
        where: { businessId: b, id: reportId },
      });
      if (!report) throw new NotFoundException("Message report not found");
      if (report.decision === dto.decision) return { decision: dto.decision };
      if (report.reviewedAt)
        throw new ConflictException("Message report already reviewed");
      const now = new Date();
      await tx.messageReport.update({
        where: { id: report.id },
        data: { decision: dto.decision, reviewedAt: now },
      });
      if (dto.decision === "HIDE") {
        await tx.message.updateMany({
          where: { businessId: b, id: report.messageId, hiddenAt: null },
          data: { hiddenAt: now },
        });
        await tx.notification.updateMany({
          where: {
            businessId: b,
            messageId: report.messageId,
            archivedAt: null,
          },
          data: { archivedAt: now },
        });
      }
      await tx.auditLog.create({
        data: {
          businessId: b,
          actorId: u.id,
          actorType: "USER",
          action: "MESSAGE_REPORT_REVIEWED",
          resourceType: "MessageReport",
          resourceId: report.id,
          result: "SUCCEEDED",
          metadata: { decision: dto.decision },
        },
      });
      return { decision: dto.decision };
    });
  }

  private requireModerator(u: AuthenticatedUser) {
    if (u.role !== "SUPER_ADMIN")
      throw new ForbiddenException("Moderation access denied");
  }

  private async participant(
    b: string,
    c: string,
    u: string,
    db: Pick<PrismaService, "conversationParticipant"> = this.db,
  ) {
    const p = await db.conversationParticipant.findFirst({
      where: {
        businessId: b,
        conversationId: c,
        userId: u,
        leftAt: null,
        conversation: conversationAudience(u),
      },
      include: { conversation: true },
    });
    if (!p) throw new ForbiddenException("Conversation access denied");
    return p.conversation;
  }
}

export function assertMessageText(text: string) {
  const normalize = (value: string) =>
    value
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\p{Cf}]/gu, "")
      .trim();
  const normalized = normalize(text);
  if (!normalized) throw new BadRequestException("Message text is empty");
  const blocked = (process.env.ORZELL_MESSAGE_BLOCKED_PHRASES ?? "")
    .split("\n")
    .map(normalize)
    .filter(Boolean);
  if (blocked.some((phrase) => normalized.includes(phrase)))
    throw new BadRequestException("Message text violates publication rules");
}
