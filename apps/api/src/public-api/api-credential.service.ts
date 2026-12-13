/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  Inject,
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
} from "@nestjs/common";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import {
  API_SCOPES,
  type ApiPrincipal,
  type ApiScope,
} from "./public-api.types.js";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
@Injectable()
export class ApiCredentialService {
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}
  async issue(clientId: string, expiresAt?: Date) {
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `api-credential:${clientId}`,
      );
      return this.issueWithinTransaction(tx, clientId, expiresAt);
    });
  }
  async rotate(businessId: string, clientId: string, expiresAt?: Date) {
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `api-credential:${clientId}`,
      );
      const client = await tx.aPIClient.findFirst({
        where: {
          id: clientId,
          status: "ACTIVE",
          application: {
            businessId,
            status: "ACTIVE",
            business: { status: "ACTIVE" },
          },
        },
        select: { id: true },
      });
      if (!client) throw new ForbiddenException("API client access denied");
      await tx.aPICredential.updateMany({
        where: { clientId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return this.issueWithinTransaction(tx, clientId, expiresAt);
    });
  }
  private async issueWithinTransaction(
    tx: PrismaService,
    clientId: string,
    expiresAt?: Date,
  ) {
    if (
      expiresAt !== undefined &&
      (!Number.isFinite(expiresAt.getTime()) ||
        expiresAt.getTime() <= Date.now())
    ) {
      throw new BadRequestException("Invalid credential expiration");
    }
    const client = await tx.aPIClient.findFirst({
      where: {
        id: clientId,
        status: "ACTIVE",
        application: { status: "ACTIVE", business: { status: "ACTIVE" } },
      },
      select: { id: true },
    });
    if (!client) throw new BadRequestException("API client not found");
    const id = `pk_${randomBytes(9).toString("base64url")}`,
      secret = randomBytes(32).toString("base64url"),
      raw = `${id}.${secret}`;
    const row = await tx.aPICredential.create({
      data: {
        clientId,
        keyId: id,
        secretHash: hash(secret),
        fingerprint: hash(raw).slice(0, 16),
        expiresAt,
      },
    });
    return {
      id: row.id,
      apiKey: raw,
      fingerprint: row.fingerprint,
      expiresAt: row.expiresAt,
    };
  }
  async authenticate(raw: string): Promise<ApiPrincipal> {
    if (typeof raw !== "string" || raw.length > 256)
      throw new UnauthorizedException("Invalid API credential");
    const [keyId, secret, ...rest] = raw.split(".");
    if (
      !keyId ||
      !secret ||
      rest.length ||
      !/^pk_[A-Za-z0-9_-]+$/.test(keyId) ||
      !/^[A-Za-z0-9_-]+$/.test(secret)
    )
      throw new UnauthorizedException("Invalid API credential");
    const credential = await this.db.aPICredential.findUnique({
      where: { keyId },
      include: {
        client: {
          include: {
            application: {
              include: { grants: true, business: { select: { status: true } } },
            },
          },
        },
      },
    });
    const supplied = Buffer.from(hash(secret), "hex"),
      stored = Buffer.from(credential?.secretHash ?? "", "hex");
    if (
      !credential ||
      stored.length !== supplied.length ||
      !timingSafeEqual(stored, supplied) ||
      credential.revokedAt ||
      (credential.expiresAt && credential.expiresAt <= new Date()) ||
      credential.client.status !== "ACTIVE" ||
      credential.client.application.status !== "ACTIVE" ||
      credential.client.application.business.status !== "ACTIVE"
    )
      throw new UnauthorizedException("Invalid or inactive API credential");
    const scopes = credential.client.application.grants.map(
      (x: any) => x.scope,
    );
    if (scopes.some((x: string) => !API_SCOPES.includes(x as ApiScope)))
      throw new ForbiddenException("Unknown scope grant");

    // Recheck active identity and the observed grant set at the database
    // boundary. A revoked/expired credential must not pass via a stale read.
    const now = new Date();
    const accepted = await this.db.aPICredential.updateMany({
      where: {
        id: credential.id,
        keyId,
        secretHash: credential.secretHash,
        revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        client: {
          id: credential.client.id,
          status: "ACTIVE",
          application: {
            id: credential.client.application.id,
            businessId: credential.client.application.businessId,
            createdBy: credential.client.application.createdBy,
            status: "ACTIVE",
            business: { status: "ACTIVE" },
            grants: {
              every: { scope: { in: scopes } },
            },
            AND: scopes.map((scope: string) => ({
              grants: { some: { scope } },
            })),
          },
        },
      },
      data: { lastUsedAt: now },
    });
    if (accepted.count !== 1)
      throw new UnauthorizedException("Invalid or inactive API credential");
    return {
      applicationId: credential.client.application.id,
      clientId: credential.client.id,
      credentialId: credential.id,
      businessId: credential.client.application.businessId,
      userId: credential.client.application.createdBy,
      scopes,
    };
  }
  assertScope(principal: ApiPrincipal, scope: ApiScope) {
    if (!API_SCOPES.includes(scope) || !principal.scopes.includes(scope))
      throw new ForbiddenException("Insufficient API scope");
  }
  revoke(credentialId: string) {
    return this.db.aPICredential.update({
      where: { id: credentialId },
      data: { revokedAt: new Date() },
    });
  }
}
