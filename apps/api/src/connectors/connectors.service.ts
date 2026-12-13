/* eslint-disable @typescript-eslint/consistent-type-imports */
import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import {
  authorizationUrl,
  googleOAuthConfig,
  oauthUnavailable,
  requestGoogleToken,
  seal,
  stateDigest,
  unseal,
} from "./google-oauth.js";

const PROVIDER = "GOOGLE";
const transactionOptions = { maxWait: 2_000, timeout: 9_000 };
const stateFormat = /^[A-Za-z0-9_-]{43}$/;
const codeFormat = /^[\x21-\x7e]{1,4096}$/;

async function requireSession(
  tx: Prisma.TransactionClient,
  userId: string,
  sessionId: string | undefined,
) {
  if (
    !sessionId ||
    !(await tx.refreshSession.findFirst({
      where: {
        id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    }))
  )
    throw new UnauthorizedException(
      "A current session is required for external connections",
    );
  return sessionId;
}

function requireGoogle(provider: string) {
  if (provider !== PROVIDER)
    throw new BadRequestException("Unsupported provider");
  return provider;
}

async function lockConnector(tx: Prisma.TransactionClient, businessId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"ORZELL_CONNECTOR_V1:" + businessId + ":" + PROVIDER}, 0))::text`;
}

@Injectable()
export class ConnectorsService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  async list(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "business:read",
    );
    const config = googleOAuthConfig();
    const connection = config
      ? await this.prisma.providerConnection.findUnique({
          where: { businessId_provider: { businessId, provider: PROVIDER } },
          select: { expiresAt: true, updatedAt: true },
        })
      : null;
    return {
      businessId,
      connections: [
        {
          provider: PROVIDER,
          status: !config
            ? "UNCONFIGURED"
            : connection
              ? "CONNECTED"
              : "DISCONNECTED",
          expiresAt: connection?.expiresAt ?? null,
          updatedAt: connection?.updatedAt ?? null,
        },
      ],
    };
  }

  async authorize(
    user: AuthenticatedUser,
    businessId: string,
    rawProvider: string,
  ) {
    const provider = requireGoogle(rawProvider);
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    const config = googleOAuthConfig();
    if (!config) throw oauthUnavailable();
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    const stateHash = stateDigest(state);
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await lockConnector(tx, businessId);
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "settings:update",
        tx,
      );
      const sessionId = await requireSession(tx, user.id, user.sessionId);
      // Reap abandoned states opportunistically without adding a worker.
      await tx.$executeRaw`
        DELETE FROM "ConnectorOAuthAttempt"
        WHERE "stateHash" IN (
          SELECT "stateHash" FROM "ConnectorOAuthAttempt"
          WHERE "expiresAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
          ORDER BY "expiresAt" ASC
          LIMIT 100 FOR UPDATE SKIP LOCKED
        ) AND "expiresAt" < (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')`;
      const data = {
        stateHash,
        actorId: user.id,
        sessionId,
        verifier: seal(config, businessId, "oauth:" + stateHash, verifier),
        expiresAt: new Date(Date.now() + 10 * 60_000),
      };
      await tx.connectorOAuthAttempt.upsert({
        where: { businessId_provider: { businessId, provider } },
        create: { ...data, businessId, provider },
        update: data,
      });
      await this.record(tx, user, businessId, "connector.oauth.started");
    }, transactionOptions);
    return { authorizationUrl: authorizationUrl(config, state, verifier) };
  }

  async finish(state: unknown, code: unknown) {
    if (typeof state !== "string" || !stateFormat.test(state)) return false;
    const config = googleOAuthConfig();
    if (!config) return false;
    const stateHash = stateDigest(state);
    const attempt = await this.prisma.connectorOAuthAttempt.findUnique({
      where: { stateHash },
      select: { businessId: true, provider: true },
    });
    if (!attempt || attempt.provider !== PROVIDER) return false;
    const businessId = attempt.businessId;
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await lockConnector(tx, businessId);
      const pending = await tx.connectorOAuthAttempt.findUnique({
        where: { stateHash },
      });
      if (
        !pending ||
        pending.businessId !== businessId ||
        pending.provider !== PROVIDER
      )
        return false;
      await tx.connectorOAuthAttempt.delete({ where: { stateHash } });
      if (
        pending.expiresAt.getTime() <= Date.now() ||
        typeof code !== "string" ||
        !codeFormat.test(code)
      )
        return false;

      const user = await tx.user.findUnique({
        where: { id: pending.actorId },
        select: { id: true, email: true, role: true },
      });
      if (!user) return false;
      let token;
      try {
        await requireSession(tx, user.id, pending.sessionId);
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "settings:update",
          tx,
        );
        const verifier = unseal(
          config,
          businessId,
          "oauth:" + stateHash,
          pending.verifier,
        );
        token = await requestGoogleToken(config, { code, verifier });
        await requireSession(tx, user.id, pending.sessionId);
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "settings:update",
          tx,
        );
      } catch {
        return false;
      }
      // A reconnect may use a different Google account. Never reuse the old refresh grant.
      if (!token?.refresh) return false;
      const data = {
        access: seal(config, businessId, "access", token.access),
        refresh: seal(config, businessId, "refresh", token.refresh),
        expiresAt: token.expiresAt,
      };
      await tx.providerConnection.upsert({
        where: { businessId_provider: { businessId, provider: PROVIDER } },
        create: { ...data, businessId, provider: PROVIDER },
        update: data,
      });
      await this.record(tx, user, businessId, "connector.oauth.connected");
      return true;
    }, transactionOptions);
  }

  async disconnect(
    user: AuthenticatedUser,
    businessId: string,
    rawProvider: string,
  ) {
    const provider = requireGoogle(rawProvider);
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await lockConnector(tx, businessId);
      await requireSession(tx, user.id, user.sessionId);
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "settings:update",
        tx,
      );
      const where = { businessId, provider };
      await tx.connectorOAuthAttempt.deleteMany({ where });
      await tx.providerConnection.deleteMany({ where });
      await this.record(tx, user, businessId, "connector.oauth.disconnected");
    }, transactionOptions);
    return { disconnected: true };
  }

  async getAccessToken(
    user: AuthenticatedUser,
    businessId: string,
    provider: "GOOGLE",
  ): Promise<string> {
    requireGoogle(provider);
    const config = googleOAuthConfig();
    if (!config) throw oauthUnavailable();
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    const access = await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        await lockConnector(tx, businessId);
        await requireSession(tx, user.id, user.sessionId);
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "settings:update",
          tx,
        );
        const where = { businessId_provider: { businessId, provider } };
        const connection = await tx.providerConnection.findUnique({ where });
        if (!connection) return null;
        if (connection.expiresAt.getTime() > Date.now() + 60_000)
          return unseal(config, businessId, "access", connection.access);

        const refresh = unseal(
          config,
          businessId,
          "refresh",
          connection.refresh,
        );
        const token = await requestGoogleToken(config, { refresh });
        if (!token) {
          await tx.providerConnection.delete({ where });
          await this.record(
            tx,
            user,
            businessId,
            "connector.oauth.grant_expired",
          );
          return null;
        }
        await this.permissions.assertBusinessAccess(
          user,
          businessId,
          "settings:update",
          tx,
        );
        await tx.providerConnection.update({
          where,
          data: {
            access: seal(config, businessId, "access", token.access),
            refresh: seal(
              config,
              businessId,
              "refresh",
              token.refresh ?? refresh,
            ),
            expiresAt: token.expiresAt,
          },
        });
        await this.record(tx, user, businessId, "connector.oauth.refreshed");
        return token.access;
      },
      transactionOptions,
    );
    if (!access) throw oauthUnavailable();
    return access;
  }

  private record(
    tx: Prisma.TransactionClient,
    user: AuthenticatedUser,
    businessId: string,
    action: string,
  ) {
    return this.audit.record(
      {
        businessId,
        actorType: user.role,
        actorId: user.id,
        action,
        resourceType: "ProviderConnection",
        resourceId: PROVIDER,
        result: "SUCCEEDED",
      },
      tx,
    );
  }
}
