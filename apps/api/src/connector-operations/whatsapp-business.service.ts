/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { hasAsciiControlCharacters } from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { IdempotencyService } from "../infrastructure/idempotency.service.js";
import { connectorJson } from "./connector-http.js";
import {
  advanceDelivery,
  whatsappMessageId,
  type WhatsAppDelivery,
} from "./whatsapp-webhook.js";
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";

const reminderOperation = "WHATSAPP_BOOKING_REMINDER_V1";
const reminderWindowMs = 24 * 60 * 60 * 1000;
const unavailable = () =>
  new ServiceUnavailableException("WhatsApp Business account unavailable");

@Injectable()
export class WhatsAppBusinessService {
  constructor(
    private readonly permissions: PermissionsService,
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
  ) {}

  async account(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    const {
      ORZELL_WHATSAPP_SYNC_ENABLED: enabled,
      ORZELL_WHATSAPP_PILOT_BUSINESS_ID: pilotBusinessId,
      ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID: accountId,
      ORZELL_WHATSAPP_SYSTEM_TOKEN: token,
      ORZELL_META_GRAPH_VERSION: version,
    } = process.env;
    if (
      enabled !== "true" ||
      pilotBusinessId !== businessId ||
      !accountId ||
      !/^[0-9]{1,32}$/.test(accountId) ||
      !token ||
      !/^[!-~]{1,8192}$/.test(token) ||
      !version ||
      !/^v[1-9][0-9]\.0$/.test(version)
    )
      throw unavailable();

    const url = new URL(`https://graph.facebook.com/${version}/${accountId}`);
    url.searchParams.set("fields", "id,name");
    const raw = await connectorJson(url, token);
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
      throw unavailable();
    const { id, name } = raw as Record<string, unknown>;
    if (
      id !== accountId ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 500 ||
      hasAsciiControlCharacters(name)
    )
      throw unavailable();
    return { businessId, account: { id, name } };
  }

  async sendBookingReminder(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    approved: boolean,
  ) {
    if (
      approved !== true ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(appointmentId)
    )
      throw new BadRequestException(
        "Explicit booking reminder approval required",
      );

    const pilot = this.reminderConfig(businessId);
    await this.assertReminderAccess(user, businessId);
    const recipient = await this.reminderRecipient(businessId, appointmentId);
    const reservation = await this.idempotency.reserve(
      {
        businessId,
        actorId: businessId,
        operation: reminderOperation,
      },
      "whatsapp-booking:" + appointmentId,
      JSON.stringify([
        appointmentId,
        recipient,
        pilot.accountId,
        pilot.senderId,
        pilot.template,
        pilot.language,
      ]),
    );
    if (reservation.statusCode === 201 && reservation.response)
      return reservation.response;
    if (reservation.statusCode !== null)
      throw new ConflictException("Invalid booking reminder receipt");

    const templateUrl = new URL(
      `https://graph.facebook.com/${pilot.version}/${pilot.accountId}/message_templates`,
    );
    templateUrl.search = new URLSearchParams({
      name: pilot.template,
      fields: "name,language,category,status",
      limit: "10",
    }).toString();
    const listing = await connectorJson(templateUrl, pilot.token);
    const candidates = this.record(listing).data;
    if (!Array.isArray(candidates) || candidates.length > 10)
      throw unavailable();
    const matching = candidates
      .map((item) => this.record(item))
      .filter(
        (item) =>
          item.name === pilot.template && item.language === pilot.language,
      );
    if (
      matching.length !== 1 ||
      matching[0]?.category !== "UTILITY" ||
      matching[0]?.status !== "APPROVED"
    )
      throw unavailable();

    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "WHATSAPP_BOOKING_REMINDER_DISPATCH_APPROVED",
      resourceType: "Appointment",
      resourceId: appointmentId,
      result: "SUCCEEDED",
    });
    await this.assertReminderAccess(user, businessId);
    const freshRecipient = await this.reminderRecipient(
      businessId,
      appointmentId,
    );
    const current = this.reminderConfig(businessId);
    if (
      freshRecipient !== recipient ||
      JSON.stringify(current) !== JSON.stringify(pilot)
    )
      throw new ConflictException("Booking reminder configuration changed");

    const sendUrl = new URL(
      `https://graph.facebook.com/${pilot.version}/${pilot.senderId}/messages`,
    );
    const result = this.record(
      await connectorJson(sendUrl, pilot.token, {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: recipient.slice(1),
        type: "template",
        template: { name: pilot.template, language: { code: pilot.language } },
      }),
    );
    if (
      result.messaging_product !== "whatsapp" ||
      !Array.isArray(result.messages) ||
      result.messages.length !== 1
    )
      throw unavailable();
    const message = this.record(result.messages[0]);
    const { id, message_status: status } = message;
    if (
      typeof id !== "string" ||
      !whatsappMessageId.test(id) ||
      (status !== undefined &&
        status !== "accepted" &&
        status !== "held_for_quality_assessment")
    )
      throw unavailable();
    const receipt = {
      businessId,
      appointmentId,
      messageId: id,
      status: status === "held_for_quality_assessment" ? "HELD" : "ACCEPTED",
    };
    await this.idempotency.complete(reservation.id, 201, receipt);
    return receipt;
  }

  async reminderDelivery(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    if (process.env.ORZELL_WHATSAPP_PILOT_BUSINESS_ID !== businessId)
      throw unavailable();
    await this.assertReminderAccess(user, businessId);
    const keyHash = createHash("sha256")
      .update("whatsapp-booking:" + appointmentId)
      .digest("hex");
    const row = await this.db.idempotencyRecord.findUnique({
      where: {
        businessId_actorId_operation_keyHash: {
          businessId,
          actorId: businessId,
          operation: reminderOperation,
          keyHash,
        },
      },
      select: { response: true, statusCode: true },
    });
    if (row?.statusCode !== 201 || !row.response) return null;
    const receipt = this.record(row.response);
    if (
      receipt.businessId !== businessId ||
      receipt.appointmentId !== appointmentId ||
      (receipt.status !== "ACCEPTED" && receipt.status !== "HELD")
    )
      return null;
    const deliveryStatus = receipt.deliveryStatus;
    const deliveryUpdatedAt = receipt.deliveryUpdatedAt;
    const verifiedDelivery =
      (deliveryStatus === "SENT" ||
        deliveryStatus === "FAILED" ||
        deliveryStatus === "DELIVERED" ||
        deliveryStatus === "READ") &&
      typeof deliveryUpdatedAt === "string" &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(deliveryUpdatedAt) &&
      Number.isFinite(Date.parse(deliveryUpdatedAt)) &&
      new Date(deliveryUpdatedAt).toISOString() === deliveryUpdatedAt;
    return {
      businessId,
      appointmentId,
      status: receipt.status,
      deliveryStatus: verifiedDelivery ? deliveryStatus : null,
      deliveryUpdatedAt: verifiedDelivery ? deliveryUpdatedAt : null,
    };
  }

  async recordDelivery(businessId: string, delivery: WhatsAppDelivery) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const rows = await this.db.idempotencyRecord.findMany({
        where: {
          businessId,
          actorId: businessId,
          operation: reminderOperation,
          statusCode: 201,
          response: { path: ["messageId"], equals: delivery.messageId },
        },
        select: { id: true, response: true },
        take: 2,
      });
      if (rows.length !== 1 || !rows[0]?.response) return;
      const row = rows[0];
      const receipt = this.record(row.response);
      if (
        receipt.businessId !== businessId ||
        receipt.messageId !== delivery.messageId ||
        typeof receipt.appointmentId !== "string" ||
        !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(receipt.appointmentId) ||
        (receipt.status !== "ACCEPTED" && receipt.status !== "HELD") ||
        !advanceDelivery(receipt.deliveryStatus, delivery.status)
      )
        return;

      const result = await this.db.idempotencyRecord.updateMany({
        where: {
          id: row.id,
          businessId,
          operation: reminderOperation,
          response: { equals: row.response as Prisma.InputJsonValue },
        },
        data: {
          response: {
            businessId,
            appointmentId: receipt.appointmentId,
            messageId: delivery.messageId,
            status: receipt.status,
            deliveryStatus: delivery.status,
            deliveryUpdatedAt: delivery.at,
          },
        },
      });
      if (result.count === 1) return;
    }
    throw unavailable();
  }

  private record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw unavailable();
    return value as Record<string, unknown>;
  }

  private reminderConfig(businessId: string) {
    const {
      ORZELL_WHATSAPP_REMINDER_ENABLED: enabled,
      ORZELL_WHATSAPP_PILOT_BUSINESS_ID: pilotBusinessId,
      ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID: accountId,
      ORZELL_WHATSAPP_SYSTEM_TOKEN: token,
      ORZELL_WHATSAPP_PHONE_NUMBER_ID: senderId,
      ORZELL_WHATSAPP_REMINDER_TEMPLATE: template,
      ORZELL_WHATSAPP_REMINDER_TEMPLATE_LANGUAGE: language,
      ORZELL_META_GRAPH_VERSION: version,
    } = process.env;
    if (
      enabled !== "true" ||
      pilotBusinessId !== businessId ||
      !accountId ||
      !/^[0-9]{1,32}$/.test(accountId) ||
      !senderId ||
      !/^[0-9]{1,32}$/.test(senderId) ||
      !token ||
      !/^[!-~]{1,8192}$/.test(token) ||
      !template ||
      !/^[a-z0-9_]{1,128}$/.test(template) ||
      !language ||
      !/^[a-z]{2}(?:_[A-Z]{2})?$/.test(language) ||
      !version ||
      !/^v[1-9][0-9]\.0$/.test(version)
    )
      throw unavailable();
    return { accountId, senderId, token, template, language, version };
  }

  private async assertReminderAccess(
    user: AuthenticatedUser,
    businessId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "notification:send",
    );
    if (
      !user.sessionId ||
      !(await this.db.refreshSession.findFirst({
        where: {
          id: user.sessionId,
          userId: user.id,
          revokedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      }))
    )
      throw new ForbiddenException("Active session required");
  }

  private async reminderRecipient(businessId: string, appointmentId: string) {
    const now = Date.now();
    const appointment = await this.db.appointment.findFirst({
      where: {
        id: appointmentId,
        businessId,
        status: "CONFIRMED",
        startsAt: { gt: new Date(now), lte: new Date(now + reminderWindowMs) },
        businessCustomer: { businessId, archivedAt: null, mergedIntoId: null },
      },
      select: {
        businessCustomer: {
          select: {
            phone: true,
            updatedAt: true,
            notificationPreferences: {
              where: {
                businessId,
                channel: "WHATSAPP",
                category: "BOOKING_REMINDER",
                transactionalEnabled: true,
              },
              select: { updatedAt: true },
              take: 1,
            },
          },
        },
      },
    });
    const customer = appointment?.businessCustomer;
    const consent = customer?.notificationPreferences[0];
    if (
      !customer?.phone ||
      !/^\+[1-9]\d{7,14}$/.test(customer.phone) ||
      !consent ||
      consent.updatedAt < customer.updatedAt
    )
      throw new ForbiddenException(
        "Valid booking and current WhatsApp opt-in required",
      );
    return customer.phone;
  }
}
