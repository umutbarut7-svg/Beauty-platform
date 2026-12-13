/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from "node:crypto";
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import {
  type WhatsAppInbound,
  whatsappWebhookConfig,
} from "./whatsapp-webhook.js";

const hour = 60 * 60 * 1000;
const phoneFormat = /^\+[1-9][0-9]{7,14}$/;
const challengeFormat = /^ORZELL [A-Za-z0-9_-]{32}$/;
const digest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const unavailable = () =>
  new ServiceUnavailableException("WhatsApp inbox unavailable");
const activeProfile = { archivedAt: null, mergedIntoId: null } as const;

function settings(businessId: string) {
  if (process.env.ORZELL_WHATSAPP_INBOX_ENABLED !== "true")
    throw new NotFoundException();
  const webhook = whatsappWebhookConfig();
  if (businessId !== webhook.businessId) throw new NotFoundException();
  const encoded = process.env.ORZELL_WHATSAPP_INBOX_ENCRYPTION_KEY;
  const retain = process.env.ORZELL_WHATSAPP_INBOX_RETENTION_HOURS;
  if (
    !encoded ||
    !/^[a-fA-F0-9]{64}$/.test(encoded) ||
    !retain ||
    !/^[1-9][0-9]{0,2}$/.test(retain)
  )
    throw unavailable();
  const rootKey = Buffer.from(encoded, "hex");
  return {
    key: createHmac("sha256", rootKey)
      .update("whatsapp-inbox-encryption-v1")
      .digest(),
    senderKey: createHmac("sha256", rootKey)
      .update("whatsapp-inbox-sender-key-v1")
      .digest(),
    maxAgeMs: Number(retain) * hour,
    scope: JSON.stringify([businessId, webhook.accountId, webhook.senderId]),
  };
}

type Settings = ReturnType<typeof settings>;
type Profile = {
  id: string;
  userCustomerId: string | null;
  phone: string | null;
};
type Grant = {
  linkedCustomer: string;
  senderHash: string;
  revision: string;
  verifiedAt: Date | null;
  revokedAt: Date | null;
  pendingUntil: Date;
};

function senderHash(config: Settings, phone: string) {
  return createHmac("sha256", config.senderKey)
    .update(JSON.stringify(["whatsapp-inbox-sender-v1", config.scope, phone]))
    .digest("hex");
}

function matches(
  config: Settings,
  profile: Profile,
  grant: Grant | null,
): grant is Grant {
  return Boolean(
    grant &&
    !grant.revokedAt &&
    profile.userCustomerId === grant.linkedCustomer &&
    profile.phone &&
    senderHash(config, profile.phone) === grant.senderHash,
  );
}

type Binding = { customerId: string; messageKey: string; revision: string };

function associatedData(config: Settings, binding: Binding) {
  return Buffer.from(
    JSON.stringify([
      "whatsapp-inbox-message-v1",
      config.scope,
      binding.customerId,
      binding.messageKey,
      binding.revision,
    ]),
  );
}

function encrypt(config: Settings, binding: Binding, body: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", config.key, iv);
  cipher.setAAD(associatedData(config, binding));
  return Buffer.concat([
    iv,
    cipher.update(body, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString("base64url");
}

function decrypt(config: Settings, binding: Binding, token: string) {
  try {
    const data = Buffer.from(token, "base64url");
    if (data.length < 29 || data.length > 4124) throw unavailable();
    const decipher = createDecipheriv(
      "aes-256-gcm",
      config.key,
      data.subarray(0, 12),
    );
    decipher.setAAD(associatedData(config, binding));
    decipher.setAuthTag(data.subarray(-16));
    return Buffer.concat([
      decipher.update(data.subarray(12, -16)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw unavailable();
  }
}

@Injectable()
export class WhatsAppInboxService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  private async assertSession(
    db: Pick<Prisma.TransactionClient, "refreshSession">,
    user: AuthenticatedUser,
  ) {
    if (!user.sessionId) throw new ForbiddenException();
    const session = await db.refreshSession.findFirst({
      where: {
        id: user.sessionId,
        userId: user.id,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (!session) throw new ForbiddenException();
  }

  private async profile(
    db: Prisma.TransactionClient,
    user: AuthenticatedUser,
    businessId: string,
  ) {
    if (user.role !== "CUSTOMER") throw new ForbiddenException();
    await this.assertSession(db, user);
    const rows = await db.businessCustomer.findMany({
      where: {
        businessId,
        ...activeProfile,
        userCustomer: { userId: user.id },
      },
      select: { id: true, phone: true, userCustomerId: true },
      take: 2,
    });
    if (rows.length !== 1) throw new NotFoundException();
    return rows[0]!;
  }

  async consent(user: AuthenticatedUser, businessId: string) {
    const config = settings(businessId);
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const profile = await this.profile(tx, user, businessId);
        const grant = await tx.whatsAppInboxConsent.findUnique({
          where: {
            businessId_customerId: { businessId, customerId: profile.id },
          },
        });
        if (!matches(config, profile, grant)) return { status: "DISABLED" };
        if (grant.verifiedAt) return { status: "ENABLED" };
        return {
          status: grant.pendingUntil > new Date() ? "PENDING" : "DISABLED",
        };
      },
      { isolationLevel: "Serializable" },
    );
  }

  async setConsent(
    user: AuthenticatedUser,
    businessId: string,
    enabled: boolean,
  ) {
    if (!enabled) return this.revoke(user, businessId);
    const config = settings(businessId);
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const profile = await this.profile(tx, user, businessId);
        const subject = { businessId, customerId: profile.id };
        const where = { businessId_customerId: subject };
        const now = new Date();
        if (
          !profile.userCustomerId ||
          !profile.phone ||
          !phoneFormat.test(profile.phone)
        )
          throw new NotFoundException();
        const existing = await tx.whatsAppInboxConsent.findUnique({ where });
        if (matches(config, profile, existing) && existing.verifiedAt)
          return { status: "ENABLED" };

        const verificationText =
          "ORZELL " + randomBytes(24).toString("base64url");
        const fields = {
          linkedCustomer: profile.userCustomerId,
          senderHash: senderHash(config, profile.phone),
          revision: digest(verificationText),
          pendingUntil: new Date(now.getTime() + 15 * 60 * 1000),
          verifiedAt: null,
          revokedAt: null,
        };
        await tx.whatsAppInboxConsent.upsert({
          where,
          create: { ...subject, ...fields },
          update: fields,
        });
        return { status: "PENDING", verificationText };
      },
      { isolationLevel: "Serializable" },
    );
  }

  private async revoke(user: AuthenticatedUser, businessId: string) {
    if (user.role !== "CUSTOMER") throw new ForbiddenException();
    return this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await this.assertSession(tx, user);
        const linked = await tx.customer.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });
        if (linked)
          await tx.whatsAppInboxConsent.updateMany({
            where: {
              businessId,
              linkedCustomer: linked.id,
              customer: { userCustomerId: linked.id },
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        return { status: "DISABLED" };
      },
      { isolationLevel: "Serializable" },
    );
  }

  async receive(businessId: string, event: WhatsAppInbound) {
    const config = settings(businessId);
    const now = new Date();
    if (
      event.at.getTime() > now.getTime() + 60_000 ||
      event.at.getTime() + config.maxAgeMs <= now.getTime()
    )
      return;
    await this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        const profile = await tx.businessCustomer.findFirst({
          where: { businessId, phone: event.from, ...activeProfile },
          select: {
            id: true,
            userCustomerId: true,
            phone: true,
            whatsappInboxConsent: true,
          },
        });
        if (!profile || !matches(config, profile, profile.whatsappInboxConsent))
          return;
        const grant = profile.whatsappInboxConsent;
        if (challengeFormat.test(event.body)) {
          if (
            !grant.verifiedAt &&
            grant.pendingUntil > now &&
            grant.revision === digest(event.body)
          ) {
            await tx.whatsAppInboxConsent.updateMany({
              where: {
                businessId,
                customerId: profile.id,
                revision: grant.revision,
                revokedAt: null,
                verifiedAt: null,
              },
              data: { verifiedAt: now },
            });
          }
          return;
        }
        if (!grant.verifiedAt || event.at < grant.verifiedAt) return;
        const binding = {
          customerId: profile.id,
          messageKey: digest(event.messageId),
          revision: grant.revision,
        };
        await tx.whatsAppInboxMessage.createMany({
          data: [
            {
              businessId,
              ...binding,
              ciphertext: encrypt(config, binding, event.body),
              receivedAt: event.at,
              expiresAt: new Date(event.at.getTime() + config.maxAgeMs),
            },
          ],
          skipDuplicates: true,
        });
      },
      { isolationLevel: "Serializable" },
    );
  }

  async list(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "notification:read",
    );
    await this.assertSession(this.db, user);
    const config = settings(businessId);
    const entries = await this.db.whatsAppInboxMessage.findMany({
      where: {
        businessId,
        expiresAt: { gt: new Date() },
        customer: {
          ...activeProfile,
          whatsappInboxConsent: { revokedAt: null, verifiedAt: { not: null } },
        },
      },
      include: {
        customer: {
          select: {
            id: true,
            userCustomerId: true,
            phone: true,
            whatsappInboxConsent: true,
          },
        },
      },
      orderBy: [{ receivedAt: "desc" }, { id: "desc" }],
      take: 50,
    });
    return {
      items: entries.flatMap((entry) => {
        const grant = entry.customer.whatsappInboxConsent;
        if (
          !matches(config, entry.customer, grant) ||
          grant.revision !== entry.revision
        )
          return [];
        return [
          {
            id: entry.id,
            customerId: entry.customerId,
            body: decrypt(config, entry, entry.ciphertext),
            receivedAt: entry.receivedAt.toISOString(),
          },
        ];
      }),
    };
  }
}
