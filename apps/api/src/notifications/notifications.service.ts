import {
  appointmentMessagingEnabled,
  conversationAudience,
} from "./appointment-message-access.js";
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { MetricsService } from "../infrastructure/metrics.service.js";
import type {
  CreateNotificationDto,
  CreateTemplateDto,
  NotificationListQueryDto,
  PreferenceDto,
  ProviderConfigDto,
  TemplateListQueryDto,
  UpdateTemplateDto,
} from "./notification.dto.js";
import {
  InAppNotificationProvider,
  TRANSACTIONAL_DELIVERY_TRANSPORT,
  type TransactionalChannel,
  type TransactionalDeliveryTransport,
  type NotificationProvider,
  type ProviderMessage,
} from "./provider.js";
import { TemplateRendererService } from "./template-renderer.service.js";
export const MAX_DELIVERY_ATTEMPTS = 3;
export const retryDelayMs = (attempt: number) =>
  Math.min(60_000, 1000 * 2 ** Math.max(0, attempt - 1));
@Injectable()
export class NotificationsService {
  private readonly providers: NotificationProvider[] = [
    new InAppNotificationProvider(),
  ];
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly renderer: TemplateRendererService,
    @Optional() private readonly metrics?: MetricsService,
    @Optional()
    @Inject(TRANSACTIONAL_DELIVERY_TRANSPORT)
    private readonly transactionalTransport?: TransactionalDeliveryTransport,
  ) {}
  async createTemplate(u: AuthenticatedUser, b: string, d: CreateTemplateDto) {
    await this.allow(u, b, "notification:template:manage");
    try {
      return await this.db.notificationTemplate.create({
        data: {
          businessId: b,
          createdById: u.id,
          name: d.name.trim(),
          channel: d.channel,
          subject: d.subject,
          body: d.body,
          variables: d.variables,
          locale: d.locale,
          status: "DRAFT",
        },
      });
    } catch (e) {
      this.unique(e, "Template already exists");
    }
  }
  async listTemplates(
    u: AuthenticatedUser,
    b: string,
    q: TemplateListQueryDto,
  ) {
    await this.allow(u, b, "notification:read");
    const where: any = {
      businessId: b,
      ...(q.status ? { status: q.status } : { archivedAt: null }),
      ...(q.channel ? { channel: q.channel } : {}),
    };
    const [items, total] = await Promise.all([
      this.db.notificationTemplate.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.db.notificationTemplate.count({ where }),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  }
  async template(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:read");
    return this.scopedTemplate(b, id);
  }
  async updateTemplate(
    u: AuthenticatedUser,
    b: string,
    id: string,
    d: UpdateTemplateDto,
  ) {
    await this.allow(u, b, "notification:template:manage");
    const t = await this.scopedTemplate(b, id);
    if (t.status === "ARCHIVED")
      throw new ConflictException("Archived template cannot be updated");
    return this.db.notificationTemplate.update({
      where: { id },
      data: { ...d, name: d.name?.trim() },
    });
  }
  async archiveTemplate(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:template:manage");
    await this.scopedTemplate(b, id);
    return this.db.notificationTemplate.update({
      where: { id },
      data: { status: "ARCHIVED", archivedAt: new Date() },
    });
  }
  async create(u: AuthenticatedUser, b: string, d: CreateNotificationDto) {
    await this.allow(u, b, "notification:manage");
    return this.createTrusted(b, d);
  }
  async createTrusted(b: string, d: CreateNotificationDto) {
    if (
      d.channel === "EMAIL" &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.recipient)
    )
      throw new BadRequestException("Invalid email recipient");
    if (
      d.channel === "PUSH" &&
      (!d.userId ||
        d.customerId ||
        d.kind !== "TRANSACTIONAL" ||
        !/^[a-zA-Z0-9_-]{1,64}$/.test(d.recipient))
    )
      throw new BadRequestException(
        "Push notifications require a registered device ID",
      );
    if (JSON.stringify(d.metadata ?? {}).length > 16_384)
      throw new BadRequestException("Notification metadata is too large");
    await this.validateRelations(b, d);
    let subject = d.subject,
      body = d.body;
    if (d.templateId) {
      const t = await this.scopedTemplate(b, d.templateId);
      if (t.status !== "ACTIVE")
        throw new ConflictException("Template is not active");
      if (t.channel !== d.channel)
        throw new BadRequestException("Template channel mismatch");
      ({ subject, body } = this.renderer.render(t, d.variables ?? {}));
    }
    if (!body) throw new BadRequestException("Body or template is required");
    const scheduled = d.scheduledAt ? new Date(d.scheduledAt) : null;
    if (scheduled && scheduled.getTime() <= Date.now())
      throw new BadRequestException("scheduledAt must be in the future");
    try {
      const n = await this.db.notification.create({
        data: {
          businessId: b,
          customerId: d.customerId,
          userId: d.userId,
          appointmentId: d.appointmentId,
          automationExecutionId: d.automationExecutionId,
          templateId: d.templateId,
          channel: d.channel,
          kind: d.kind,
          category: d.category,
          recipient: d.recipient,
          subject,
          body,
          status: scheduled ? "SCHEDULED" : "PENDING",
          scheduledAt: scheduled,
          correlationId: d.correlationId,
          causationId: d.causationId,
          idempotencyKey: d.idempotencyKey,
          metadata: d.metadata ?? {},
        },
      });
      await this.audit(
        b,
        n,
        d.scheduledAt ? "NOTIFICATION_SCHEDULED" : "NOTIFICATION_CREATED",
      );
      return n;
    } catch (e) {
      this.unique(e, "Notification idempotency key already exists");
    }
  }
  private customerInboxScope(
    u: AuthenticatedUser,
  ): Prisma.NotificationWhereInput {
    if (u.role !== "CUSTOMER") throw new ForbiddenException();
    const profile = {
      archivedAt: null,
      mergedIntoId: null,
      userCustomer: { userId: u.id },
    };
    const accountNotifications: Prisma.NotificationWhereInput = {
      messageId: null,
      business: { customers: { some: profile } },
      AND: [
        { OR: [{ customerId: null }, { customer: profile }] },
        {
          OR: [
            { appointmentId: null },
            { appointment: { customer: { userId: u.id } } },
            { appointment: { customerId: null, businessCustomer: profile } },
          ],
        },
      ],
    };
    return {
      userId: u.id,
      channel: "IN_APP",
      status: { in: ["SENT", "DELIVERED"] },
      archivedAt: null,
      AND: [
        {
          OR: [
            accountNotifications,
            ...(appointmentMessagingEnabled()
              ? [
                  {
                    ...this.visibleMessageAlert(u),
                    appointment: { customer: { userId: u.id } },
                  },
                ]
              : []),
          ],
        },
      ],
    };
  }

  private visibleMessageAlert(
    u: AuthenticatedUser,
  ): Prisma.NotificationWhereInput {
    return {
      userId: u.id,
      message: {
        hiddenAt: null,
        sender: { accountDeletedAt: null },
        conversation: {
          ...conversationAudience(u.id),
          participants: { some: { userId: u.id, leftAt: null } },
        },
      },
    };
  }

  private notificationVisibility(
    u: AuthenticatedUser,
  ): Prisma.NotificationWhereInput {
    if (!appointmentMessagingEnabled()) return { messageId: null };
    return { OR: [{ messageId: null }, this.visibleMessageAlert(u)] };
  }

  async customerInbox(u: AuthenticatedUser, after?: string) {
    const scope = this.customerInboxScope(u);
    if (
      after !== undefined &&
      (typeof after !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(after))
    )
      throw new BadRequestException("Invalid notification cursor");
    const cursor = after
      ? await this.db.notification.findFirst({
          where: { ...scope, id: after },
          select: { id: true, createdAt: true },
        })
      : null;
    if (after && !cursor) throw new NotFoundException("Notification not found");
    const pageSize = 20;
    const [rows, unreadCount] = await Promise.all([
      this.db.notification.findMany({
        where: {
          ...scope,
          ...(cursor && {
            OR: [
              { createdAt: { lt: cursor.createdAt } },
              { createdAt: cursor.createdAt, id: { lt: cursor.id } },
            ],
          }),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: pageSize + 1,
        select: {
          id: true,
          subject: true,
          body: true,
          createdAt: true,
          readAt: true,
          business: { select: { name: true } },
        },
      }),
      this.db.notification.count({ where: { ...scope, readAt: null } }),
    ]);
    const items = rows.slice(0, pageSize);
    return {
      items,
      unreadCount,
      nextCursor: rows.length > pageSize ? (items.at(-1)?.id ?? null) : null,
    };
  }
  async readVisibleCustomerNotifications(u: AuthenticatedUser, ids: unknown) {
    const scope = this.customerInboxScope(u);
    if (
      !Array.isArray(ids) ||
      ids.length < 1 ||
      ids.length > 20 ||
      new Set(ids).size !== ids.length ||
      ids.some((x) => typeof x !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(x))
    )
      throw new BadRequestException("Invalid notification selection");
    // Keep every original audience restriction in the write. No existence oracle for foreign identifiers.
    await this.db.notification.updateMany({
      where: { ...scope, id: { in: ids }, readAt: null },
      data: { readAt: new Date() },
    });
    return this.customerInbox(u);
  }
  async readCustomerNotification(u: AuthenticatedUser, id: string) {
    const where = { ...this.customerInboxScope(u), id };
    const updated = await this.db.notification.updateMany({
      where: { ...where, readAt: null },
      data: { readAt: new Date() },
    });
    if (!updated.count && !(await this.db.notification.count({ where })))
      throw new NotFoundException("Notification not found");
    return { id };
  }
  async list(u: AuthenticatedUser, b: string, q: NotificationListQueryDto) {
    await this.allow(u, b, "notification:read");
    const manages = await this.canManage(u, b);
    const where: any = {
      businessId: b,
      ...(manages ? {} : { userId: u.id }),
      ...this.notificationVisibility(u),
      archivedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.channel ? { channel: q.channel } : {}),
      ...(q.customerId ? { customerId: q.customerId } : {}),
      ...(q.appointmentId ? { appointmentId: q.appointmentId } : {}),
      ...(q.from || q.to
        ? {
            createdAt: {
              ...(q.from ? { gte: new Date(q.from) } : {}),
              ...(q.to ? { lte: new Date(q.to) } : {}),
            },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.db.notification.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
      }),
      this.db.notification.count({ where }),
    ]);
    return { items, total, page: q.page, limit: q.limit };
  }
  async get(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:read");
    const notification = await this.scoped(b, id);
    if (
      notification.messageId &&
      !(await this.db.notification.count({
        where: {
          businessId: b,
          id,
          archivedAt: null,
          ...this.notificationVisibility(u),
        },
      }))
    )
      throw new NotFoundException("Notification not found");
    if (notification.userId !== u.id && !(await this.canManage(u, b)))
      throw new ForbiddenException("Notification access denied");
    return notification;
  }
  async unreadCount(u: AuthenticatedUser, b: string) {
    await this.allow(u, b, "notification:read");
    return {
      count: await this.db.notification.count({
        where: {
          businessId: b,
          userId: u.id,
          channel: "IN_APP",
          readAt: null,
          archivedAt: null,
          ...this.notificationVisibility(u),
        },
      }),
    };
  }
  async markRead(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:read");
    const n = await this.scoped(b, id);
    if (
      n.messageId &&
      !(await this.db.notification.count({
        where: {
          businessId: b,
          id,
          archivedAt: null,
          ...this.notificationVisibility(u),
        },
      }))
    )
      throw new NotFoundException("Notification not found");
    if (n.userId !== u.id) await this.allow(u, b, "notification:manage");
    if (n.channel !== "IN_APP")
      throw new BadRequestException(
        "Only in-app notifications have read state",
      );
    return this.db.notification.update({
      where: { id },
      data: { readAt: n.readAt ?? new Date() },
    });
  }
  async markAllRead(u: AuthenticatedUser, b: string) {
    await this.allow(u, b, "notification:read");
    return this.db.notification.updateMany({
      where: { businessId: b, userId: u.id, channel: "IN_APP", readAt: null },
      data: { readAt: new Date() },
    });
  }
  async send(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:send");
    return this.sendTrusted(b, id);
  }
  async sendTrusted(b: string, id: string) {
    const n = await this.scoped(b, id);
    if (n.status === "SCHEDULED" && n.scheduledAt && n.scheduledAt > new Date())
      throw new ConflictException("Notification is not due");
    if (["SENT", "DELIVERED", "CANCELLED", "SKIPPED"].includes(n.status))
      return n;
    const externalChannel: TransactionalChannel | undefined =
      n.channel === "EMAIL" || n.channel === "SMS" || n.channel === "PUSH"
        ? n.channel
        : undefined;
    const external =
      externalChannel && this.transactionalTransport
        ? await this.transactionalProvider(b, externalChannel)
        : undefined;
    if (
      (await this.optedOut(b, n)) ||
      (external &&
        !(await this.transactionalRecipientAllowed(b, n, external.channel)))
    ) {
      const skipped = await this.db.notification.updateMany({
        where: {
          id,
          businessId: b,
          status: { in: ["PENDING", "SCHEDULED", "FAILED"] },
        },
        data: { status: "SKIPPED" },
      });
      if (skipped.count !== 1)
        throw new ConflictException("Notification is no longer pending");
      const row = await this.scoped(b, id);
      await this.audit(b, row, "NOTIFICATION_SKIPPED");
      return row;
    }
    const claimed = await this.db.notification.updateMany({
      where: {
        id,
        businessId: b,
        status: { in: ["PENDING", "SCHEDULED", "FAILED"] },
      },
      data: { status: "PROCESSING" },
    });
    if (claimed.count !== 1)
      throw new ConflictException("Notification is already processing");
    if (
      externalChannel &&
      this.transactionalTransport &&
      (await this.db.notificationDelivery.findFirst({
        where: {
          businessId: b,
          notificationId: id,
          provider: { not: "unconfigured" },
        },
        select: { id: true },
      }))
    ) {
      await this.db.notification.update({
        where: { id },
        data: { status: "FAILED" },
      });
      throw new ConflictException("External delivery already attempted");
    }
    const attempts = await this.db.notificationDelivery.count({
      where: { businessId: b, notificationId: id },
    });
    if (attempts >= MAX_DELIVERY_ATTEMPTS) {
      await this.db.notification.update({
        where: { id },
        data: { status: "FAILED" },
      });
      throw new ConflictException("Delivery retry limit reached");
    }
    const provider = this.providers.find((p) => p.supports(n.channel));
    const attempt = attempts + 1;
    const delivery = await this.db.notificationDelivery.create({
      data: {
        businessId: b,
        notificationId: id,
        provider: external?.provider ?? provider?.name ?? "unconfigured",
        attempt,
        status: "PENDING",
        metadata: {},
      },
    });
    try {
      if (!provider && !external)
        throw Object.assign(
          new Error(`No provider configured for ${n.channel}`),
          { retryable: false },
        );
      const message = {
        notificationId: id,
        channel: n.channel,
        recipient: n.recipient,
        subject: n.subject ?? undefined,
        body: n.body,
      };
      const result = external
        ? await this.dispatchTransactional(b, n, external, message)
        : await provider!.send(message);
      await this.db.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: result.delivered ? "DELIVERED" : "SENT",
          providerMessageId: result.providerMessageId,
          deliveredAt: result.delivered ? new Date() : undefined,
        },
      });
      const sent = await this.db.notification.update({
        where: { id },
        data: {
          status: result.delivered ? "DELIVERED" : "SENT",
          sentAt: new Date(),
        },
      });
      await this.audit(
        b,
        sent,
        result.delivered ? "NOTIFICATION_DELIVERED" : "NOTIFICATION_SENT",
      );
      this.metrics?.notification(true);
      return sent;
    } catch (e) {
      const msg = external
        ? "External delivery not confirmed"
        : e instanceof Error
          ? e.message
          : "Provider failed";
      await this.db.notificationDelivery.update({
        where: { id: delivery.id },
        data: {
          status: "FAILED",
          errorCode:
            (e as any)?.retryable === false
              ? "NOT_CONFIGURED"
              : "PROVIDER_ERROR",
          errorMessage: msg,
          failedAt: new Date(),
          metadata: external ? {} : { retryAfterMs: retryDelayMs(attempt) },
        },
      });
      const failed = await this.db.notification.update({
        where: { id },
        data: { status: "FAILED" },
      });
      await this.audit(b, failed, "NOTIFICATION_FAILED");
      this.metrics?.notification(false);
      return failed;
    }
  }
  async cancel(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:manage");
    await this.scoped(b, id);
    const cancelled = await this.db.notification.updateMany({
      where: {
        id,
        businessId: b,
        status: { in: ["PENDING", "SCHEDULED", "FAILED", "SKIPPED"] },
      },
      data: { status: "CANCELLED" },
    });
    if (cancelled.count !== 1)
      throw new ConflictException("Notification cannot be cancelled");
    const v = await this.scoped(b, id);
    await this.audit(b, v, "NOTIFICATION_CANCELLED");
    return v;
  }
  async retry(u: AuthenticatedUser, b: string, id: string) {
    await this.allow(u, b, "notification:send");
    const n = await this.scoped(b, id);
    if (n.status !== "FAILED")
      throw new ConflictException("Only failed notifications can be retried");
    return this.sendTrusted(b, id);
  }
  async preferences(
    u: AuthenticatedUser,
    b: string,
    customerId?: string,
    userId?: string,
  ) {
    await this.allow(u, b, "notification:read");
    if (
      (customerId || (userId && userId !== u.id)) &&
      !(await this.canManage(u, b))
    )
      throw new ForbiddenException("Notification preference access denied");
    return this.db.notificationPreference.findMany({
      where: {
        businessId: b,
        ...(customerId ? { customerId } : {}),
        ...(userId ? { userId } : {}),
      },
      orderBy: { channel: "asc" },
    });
  }
  async setPreference(u: AuthenticatedUser, b: string, d: PreferenceDto) {
    const ownDevice =
      d.channel === "PUSH" && d.userId === u.id && !d.customerId;
    await this.allow(
      u,
      b,
      ownDevice ? "notification:read" : "notification:manage",
    );
    if (d.channel === "PUSH" && d.userId && (!ownDevice || d.marketingEnabled))
      throw new ForbiddenException(
        "Only the device owner can set transactional push preferences",
      );
    if ((d.customerId ? 1 : 0) + (d.userId ? 1 : 0) !== 1)
      throw new BadRequestException(
        "Exactly one preference subject is required",
      );
    if ((d.customerId || d.userId !== u.id) && !(await this.canManage(u, b)))
      throw new ForbiddenException("Notification preference access denied");
    await this.validateRelations(b, d as any);
    const scopeKey = d.customerId
      ? `customer:${d.customerId}`
      : `user:${d.userId}`;
    return this.db.notificationPreference.upsert({
      where: {
        businessId_scopeKey_channel_category: {
          businessId: b,
          scopeKey,
          channel: d.channel,
          category: d.category,
        },
      },
      create: {
        businessId: b,
        scopeKey,
        customerId: d.customerId,
        userId: d.userId,
        channel: d.channel,
        category: d.category,
        transactionalEnabled: d.transactionalEnabled,
        marketingEnabled: d.marketingEnabled,
      },
      update: {
        transactionalEnabled: d.transactionalEnabled,
        marketingEnabled: d.marketingEnabled,
      },
    });
  }
  async providerConfigs(u: AuthenticatedUser, b: string) {
    await this.allow(u, b, "notification:provider:manage");
    return this.db.notificationProviderConfig.findMany({
      where: { businessId: b },
      select: {
        id: true,
        channel: true,
        provider: true,
        enabled: true,
        config: true,
        secretReference: true,
        updatedAt: true,
      },
      orderBy: [{ channel: "asc" }, { provider: "asc" }],
    });
  }
  async setProviderConfig(
    u: AuthenticatedUser,
    b: string,
    d: ProviderConfigDto,
  ) {
    await this.allow(u, b, "notification:provider:manage");
    const serialized = JSON.stringify(d.config).toLowerCase();
    if (/password|secret|token|api[_-]?key|credential/.test(serialized))
      throw new BadRequestException(
        "Provider secrets must use secretReference",
      );
    return this.db.notificationProviderConfig.upsert({
      where: {
        businessId_channel_provider: {
          businessId: b,
          channel: d.channel,
          provider: d.provider,
        },
      },
      create: { businessId: b, ...d },
      update: {
        enabled: d.enabled,
        config: d.config,
        secretReference: d.secretReference,
      },
      select: {
        id: true,
        channel: true,
        provider: true,
        enabled: true,
        config: true,
        secretReference: true,
        updatedAt: true,
      },
    });
  }
  private async transactionalProvider(
    b: string,
    channel: TransactionalChannel,
  ) {
    const transport = this.transactionalTransport;
    if (!transport) return undefined;
    const provider = transport.providers[channel];
    if (!provider || provider === "unconfigured") return undefined;
    const config = await this.db.notificationProviderConfig.findUnique({
      where: {
        businessId_channel_provider: { businessId: b, channel, provider },
      },
      select: { enabled: true, secretReference: true },
    });
    if (
      !config?.enabled ||
      !config.secretReference?.trim() ||
      (transport.allows &&
        !transport.allows(channel, b, config.secretReference))
    )
      return undefined;
    return {
      channel,
      provider,
      secretReference: config.secretReference,
      transport,
    };
  }

  private async transactionalRecipientAllowed(
    b: string,
    n: any,
    channel: TransactionalChannel,
  ) {
    if (channel === "PUSH") {
      if (
        n.kind !== "TRANSACTIONAL" ||
        n.customerId ||
        !n.userId ||
        n.category === "MARKETING"
      )
        return false;
      const member = await this.db.businessMember.findUnique({
        where: { userId_businessId: { businessId: b, userId: n.userId } },
        select: { id: true },
      });
      if (!member) return false;
      const preference = await this.db.notificationPreference.findUnique({
        where: {
          businessId_scopeKey_channel_category: {
            businessId: b,
            scopeKey: "user:" + n.userId,
            channel,
            category: n.category,
          },
        },
        select: { transactionalEnabled: true },
      });
      return preference?.transactionalEnabled === true;
    }
    if (n.kind !== "TRANSACTIONAL" || !n.customerId) return false;
    const customer = await this.db.businessCustomer.findFirst({
      where: {
        businessId: b,
        id: n.customerId,
        archivedAt: null,
        mergedIntoId: null,
      },
      select: {
        email: true,
        phone: true,
        emailConsent: true,
        smsConsent: true,
      },
    });
    const matches =
      channel === "EMAIL"
        ? customer?.emailConsent &&
          typeof customer.email === "string" &&
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email) &&
          customer.email.toLowerCase() === String(n.recipient).toLowerCase()
        : customer?.smsConsent &&
          typeof customer.phone === "string" &&
          /^\+[1-9]\d{7,14}$/.test(customer.phone) &&
          customer.phone === n.recipient;
    if (!matches) return false;
    const preference = await this.db.notificationPreference.findUnique({
      where: {
        businessId_scopeKey_channel_category: {
          businessId: b,
          scopeKey: "customer:" + n.customerId,
          channel,
          category: n.category,
        },
      },
      select: { transactionalEnabled: true },
    });
    return preference?.transactionalEnabled === true;
  }

  private async dispatchTransactional(
    businessId: string,
    n: any,
    external: NonNullable<
      Awaited<ReturnType<NotificationsService["transactionalProvider"]>>
    >,
    message: ProviderMessage,
  ) {
    if (
      !(await this.transactionalRecipientAllowed(
        businessId,
        n,
        external.channel,
      ))
    )
      throw new Error("Consent changed before dispatch");
    const current = await this.transactionalProvider(
      businessId,
      external.channel,
    );
    if (!current || current.secretReference !== external.secretReference)
      throw new Error("Provider changed before dispatch");
    const { providerMessageId } = await external.transport.send({
      ...message,
      ...(external.channel === "PUSH" ? { userId: n.userId } : {}),
      businessId,
      channel: external.channel,
      secretReference: external.secretReference,
      idempotencyKey: "orzell-notification:" + message.notificationId,
    });
    if (
      typeof providerMessageId !== "string" ||
      !/^[A-Za-z0-9._:-]{1,200}$/.test(providerMessageId)
    )
      throw new Error("Invalid provider receipt");
    return { providerMessageId, delivered: false };
  }

  private async optedOut(b: string, n: any) {
    if (n.category === "SECURITY") return false;
    const scopeKey = n.customerId
      ? `customer:${n.customerId}`
      : n.userId
        ? `user:${n.userId}`
        : null;
    if (!scopeKey) return n.kind === "MARKETING";
    const p = await this.db.notificationPreference.findUnique({
      where: {
        businessId_scopeKey_channel_category: {
          businessId: b,
          scopeKey,
          channel: n.channel,
          category: n.category,
        },
      },
    });
    return n.kind === "MARKETING"
      ? !p?.marketingEnabled
      : p?.transactionalEnabled === false;
  }
  private async validateRelations(b: string, d: any) {
    for (const [key, repo, label] of [
      ["customerId", this.db.businessCustomer, "Customer"],
      ["appointmentId", this.db.appointment, "Appointment"],
      ["templateId", this.db.notificationTemplate, "Template"],
    ] as const)
      if (
        d[key] &&
        !(await repo.findFirst({ where: { id: d[key], businessId: b } }))
      )
        throw new NotFoundException(`${label} not found`);
    if (
      d.automationExecutionId &&
      !(await this.db.automationExecution.findFirst({
        where: { id: d.automationExecutionId, businessId: b },
      }))
    )
      throw new NotFoundException("Automation execution not found");
  }
  private async audit(b: string, n: any, type: string) {
    const id = `notification:${n.id}:${type}`;
    await this.db.automationEvent.upsert({
      where: { id },
      create: {
        id,
        businessId: b,
        eventType: type,
        occurredAt: new Date(),
        customerId: n.customerId,
        appointmentId: n.appointmentId,
        metadata: { notificationId: n.id, status: n.status },
        correlationId: n.correlationId ?? n.id,
        causationId: n.causationId,
        depth: 0,
      },
      update: {},
    });
  }
  private async scoped(b: string, id: string) {
    const n = await this.db.notification.findFirst({
      where: { id, businessId: b, archivedAt: null },
    });
    if (!n) throw new NotFoundException("Notification not found");
    return n;
  }
  private async scopedTemplate(b: string, id: string) {
    const t = await this.db.notificationTemplate.findFirst({
      where: { id, businessId: b },
    });
    if (!t) throw new NotFoundException("Notification template not found");
    return t;
  }
  private allow(u: AuthenticatedUser, b: string, p: any) {
    return this.permissions.assertBusinessAccess(u, b, p);
  }
  private async canManage(u: AuthenticatedUser, b: string) {
    try {
      await this.allow(u, b, "notification:manage");
      return true;
    } catch (error) {
      if (error instanceof ForbiddenException) return false;
      throw error;
    }
  }
  private unique(e: unknown, msg: string): never {
    if ((e as any)?.code === "P2002") throw new ConflictException(msg);
    throw e;
  }
}
