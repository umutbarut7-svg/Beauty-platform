import { Prisma } from "@prisma/client";
/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { createHash, randomUUID } from "node:crypto";
import type {
  SemanticMatches,
  VisualMatchingStatus,
  VisualArea,
  VisualExpertOptions,
  DesiredLookExpertOptions,
} from "@beauty-platform/types";
import { visualTargetCosmeticServiceTerm } from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { SemanticService } from "./semantic.service.js";
import { VisualService } from "./visual.service.js";
import { validateVisualPlan } from "./providers/openai-beauty.provider.js";
import { cosmeticExpertOptions } from "./visual-expert-options.js";
import { visualCatalogFilter } from "./visual-service-compatibility.js";
import type { RefreshVisualMatchesDto } from "./visual.dto.js";

type MatchingContext = {
  query: string;
  acceptsTitle: ReturnType<typeof visualCatalogFilter>;
};
type SavedMatching = {
  matchingStatus: string | null;
  matchingRequestId: string | null;
  matchingOutput: unknown;
};

function refreshRevision(id: string, row: SavedMatching) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        id,
        row.matchingStatus,
        row.matchingRequestId,
        row.matchingOutput,
      ]),
    )
    .digest("hex");
}

type MatchReference = {
  businessId: string;
  serviceId: string;
  similarity: number;
  sourceUpdatedAt: string;
  businessUpdatedAt: string;
};
type PublicService = {
  id: string;
  businessId: string;
  name: string;
  updatedAt: Date;
  business: { name: string; updatedAt: Date };
};

@Injectable()
export class VisualMatchesService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly visual: VisualService,
    private readonly semantic: SemanticService,
  ) {}

  private async locked<T>(
    user: AuthenticatedUser,
    id: string,
    action: (tx: PrismaService, context: MatchingContext) => Promise<T>,
  ) {
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-photo:${user.id}`,
      );
      const session = await this.visual.get(user, id, tx);
      if (session.status !== "PLAN")
        throw new BadRequestException("VISUAL_PLAN_REQUIRED");
      const request = await tx.mvpPhotoAnalysis.findFirst({
        where: {
          id,
          ownerId: user.id,
          status: "PLAN",
          expiresAt: { gt: new Date() },
        },
        select: { intent: true, target: true },
      });
      if (!request) throw new ConflictException("VISUAL_SESSION_CHANGED");
      const query = validateVisualPlan(
        session.output,
        session.area,
      ).searchQuery;
      return action(tx, {
        query,
        acceptsTitle: visualCatalogFilter(
          request.intent,
          request.target,
          query,
        ),
      });
    }) as Promise<T>;
  }

  async experts(
    user: AuthenticatedUser,
    id: string,
    area: unknown = "HAIR",
  ): Promise<VisualExpertOptions> {
    if (area !== "HAIR" && area !== "SKIN" && area !== "NAIL")
      throw new BadRequestException("UNSUPPORTED_VISUAL_AREA");
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-photo:${user.id}`,
      );
      const session = await this.visual.get(user, id, tx, area as VisualArea);
      if (
        session.status !== "PLAN" ||
        session.provider !== "OPENAI" ||
        !session.model ||
        session.attempts < 1
      )
        throw new BadRequestException("VISUAL_PLAN_REQUIRED");
      const query = validateVisualPlan(
        session.output,
        session.area,
      ).searchQuery;
      if (area === "HAIR") {
        const request = await tx.mvpPhotoAnalysis.findFirst({
          where: {
            id,
            ownerId: user.id,
            status: "PLAN",
            expiresAt: { gt: new Date() },
          },
          select: { intent: true, target: true },
        });
        if (!request) throw new ConflictException("VISUAL_SESSION_CHANGED");
        const filter = visualCatalogFilter(
          request.intent,
          request.target,
          query,
        );
        if (!filter)
          return {
            area,
            sessionId: id,
            serviceTerm: null,
            status: "CONSULTATION_UNCLEAR",
            truncated: false,
            items: [],
          };
        return cosmeticExpertOptions(tx, area, id, query, filter);
      }
      return cosmeticExpertOptions(tx, area, id, query);
    });
  }

  async targetExperts(
    user: AuthenticatedUser,
    id: string,
    targetPhotoId: string,
    area: unknown,
    attempt: unknown,
    requested: unknown,
  ): Promise<DesiredLookExpertOptions> {
    if (area !== "HAIR" && area !== "SKIN" && area !== "NAIL")
      throw new BadRequestException("UNSUPPORTED_VISUAL_AREA");
    const term =
      typeof requested === "string" && requested.length <= 100
        ? visualTargetCosmeticServiceTerm(area, requested)
        : undefined;
    if (!term || typeof attempt !== "string" || !/^[1-3]$/.test(attempt))
      throw new BadRequestException("INVALID_TARGET_COSMETIC_SERVICE");
    const attempts = Number(attempt);
    return this.db.$transaction(async (tx: PrismaService) => {
      await tx.$queryRawUnsafe(
        "SELECT pg_advisory_xact_lock(hashtext($1))::text",
        `mvp-photo:${user.id}`,
      );
      await this.visual.requireDesiredLookConsultation(
        user,
        id,
        area,
        targetPhotoId,
        attempts,
        tx,
      );
      const options = await cosmeticExpertOptions(
        tx,
        area,
        id,
        term,
        undefined,
        true,
      );
      // Expiry/policy may have changed during catalogue reads.
      await this.visual.requireDesiredLookConsultation(
        user,
        id,
        area,
        targetPhotoId,
        attempts,
        tx,
      );
      return {
        ...options,
        basis: "CUSTOMER_SELECTED_TARGET_SERVICE" as const,
        targetPhotoId,
        attempts,
      };
    });
  }

  private async project(
    tx: PrismaService,
    input: unknown,
    acceptsTitle: ReturnType<typeof visualCatalogFilter>,
  ): Promise<SemanticMatches> {
    if (
      !Array.isArray(input) ||
      input.length > 20 ||
      input.some(
        (item) =>
          !item ||
          typeof item.businessId !== "string" ||
          typeof item.serviceId !== "string" ||
          typeof item.similarity !== "number" ||
          !Number.isFinite(item.similarity) ||
          typeof item.sourceUpdatedAt !== "string" ||
          typeof item.businessUpdatedAt !== "string",
      )
    )
      throw new ServiceUnavailableException("VISUAL_MATCH_UNAVAILABLE");
    const references = input as MatchReference[];
    if (!acceptsTitle)
      return {
        provider: "OPENAI_PGVECTOR",
        status: "NO_MATCH",
        reason: "CONSULTATION_UNCLEAR",
        items: [],
      };
    const current: PublicService[] = references.length
      ? await tx.service.findMany({
          where: {
            OR: references.map(({ businessId, serviceId }) => ({
              businessId,
              id: serviceId,
            })),
            isActive: true,
            isBookable: true,
            category: { isActive: true },
            staffProfiles: {
              some: {
                isActive: true,
                staff: {
                  isActive: true,
                  acceptsBookings: true,
                  locations: { some: { location: { isActive: true } } },
                },
              },
            },
            business: { isPublic: true, status: "ACTIVE" },
          },
          select: {
            id: true,
            businessId: true,
            name: true,
            updatedAt: true,
            business: { select: { name: true, updatedAt: true } },
          },
        })
      : [];
    const items = references.flatMap((reference) => {
      const service = current.find(
        (item) =>
          item.id === reference.serviceId &&
          item.businessId === reference.businessId &&
          item.updatedAt.toISOString() === reference.sourceUpdatedAt &&
          item.business.updatedAt.toISOString() === reference.businessUpdatedAt,
      );
      return service && acceptsTitle(service.name)
        ? [
            {
              businessId: reference.businessId,
              serviceId: reference.serviceId,
              similarity: reference.similarity,
              businessName: service.business.name,
              serviceName: service.name,
            },
          ]
        : [];
    });
    return {
      provider: "OPENAI_PGVECTOR",
      status: items.length ? "MATCHED" : "NO_MATCH",
      items,
    };
  }

  get(user: AuthenticatedUser, id: string): Promise<VisualMatchingStatus> {
    return this.locked(user, id, async (tx, context) => {
      const row = await tx.mvpPhotoAnalysis.findUniqueOrThrow({
        where: { id },
        select: {
          matchingStatus: true,
          matchingOutput: true,
          matchingRequestId: true,
        },
      });
      const status = row.matchingStatus ?? "NOT_REQUESTED";
      if (!["NOT_REQUESTED", "RUNNING", "READY", "FAILED"].includes(status))
        throw new ServiceUnavailableException("VISUAL_MATCH_UNAVAILABLE");
      const result =
        status === "READY" ||
        (status === "FAILED" && Array.isArray(row.matchingOutput))
          ? await this.project(tx, row.matchingOutput, context.acceptsTitle)
          : null;
      return {
        status: status as VisualMatchingStatus["status"],
        result,
        ...(context.acceptsTitle && result?.status === "NO_MATCH"
          ? { refreshRevision: refreshRevision(id, row) }
          : {}),
      };
    });
  }

  async create(user: AuthenticatedUser, id: string): Promise<SemanticMatches> {
    const requestId = randomUUID();
    const claim = await this.locked(user, id, async (tx, context) => {
      const { query, acceptsTitle } = context;
      const row = await tx.mvpPhotoAnalysis.findUniqueOrThrow({
        where: { id },
        select: { matchingStatus: true, matchingOutput: true },
      });
      if (
        row.matchingStatus === "READY" ||
        (row.matchingStatus === "FAILED" && Array.isArray(row.matchingOutput))
      )
        return {
          result: await this.project(tx, row.matchingOutput, acceptsTitle),
          query,
        };
      if (row.matchingStatus === "RUNNING")
        throw new ConflictException("VISUAL_MATCH_RUNNING");
      if (row.matchingStatus !== null && row.matchingStatus !== "FAILED")
        throw new ServiceUnavailableException("VISUAL_MATCH_UNAVAILABLE");
      if (!acceptsTitle) {
        const completed = await tx.mvpPhotoAnalysis.updateMany({
          where: {
            id,
            ownerId: user.id,
            status: "PLAN",
            expiresAt: { gt: new Date() },
            matchingStatus: row.matchingStatus,
          },
          data: {
            matchingStatus: "READY",
            matchingOutput: [],
            matchingRequestId: null,
          },
        });
        if (completed.count !== 1)
          throw new ConflictException("VISUAL_SESSION_CHANGED");
        return { result: await this.project(tx, [], acceptsTitle), query };
      }
      const claimed = await tx.mvpPhotoAnalysis.updateMany({
        where: {
          id,
          ownerId: user.id,
          status: "PLAN",
          expiresAt: { gt: new Date() },
          matchingStatus: row.matchingStatus,
        },
        data: {
          matchingStatus: "RUNNING",
          matchingRequestId: requestId,
          matchingOutput: Prisma.DbNull,
        },
      });
      if (claimed.count !== 1)
        throw new ConflictException("VISUAL_SESSION_CHANGED");
      return { result: null, query };
    });
    if (claim.result) return claim.result;
    return this.searchAndSave(user, id, requestId, claim.query, false);
  }

  async refresh(
    user: AuthenticatedUser,
    id: string,
    dto: RefreshVisualMatchesDto,
  ): Promise<VisualMatchingStatus> {
    const claim = await this.locked(user, id, async (tx, context) => {
      const row = await tx.mvpPhotoAnalysis.findUniqueOrThrow({
        where: { id },
        select: {
          matchingStatus: true,
          matchingOutput: true,
          matchingRequestId: true,
        },
      });
      if (row.matchingStatus === "RUNNING")
        throw new ConflictException("VISUAL_MATCH_RUNNING");
      if (row.matchingRequestId === dto.requestId) {
        if (row.matchingStatus !== "READY")
          throw new ConflictException("VISUAL_MATCH_REFRESH_FAILED");
        return { replay: true, query: context.query };
      }
      if (refreshRevision(id, row) !== dto.expectedRevision)
        throw new ConflictException("VISUAL_MATCH_CHANGED");
      if (
        !["READY", "FAILED"].includes(row.matchingStatus ?? "") ||
        !Array.isArray(row.matchingOutput) ||
        !context.acceptsTitle
      )
        throw new BadRequestException("VISUAL_MATCH_REFRESH_UNAVAILABLE");
      const previous = await this.project(
        tx,
        row.matchingOutput,
        context.acceptsTitle,
      );
      if (previous.status !== "NO_MATCH")
        throw new BadRequestException("VISUAL_MATCH_REFRESH_UNAVAILABLE");
      const saved = await tx.mvpPhotoAnalysis.updateMany({
        where: {
          id,
          ownerId: user.id,
          status: "PLAN",
          expiresAt: { gt: new Date() },
          matchingStatus: row.matchingStatus,
          matchingRequestId: row.matchingRequestId,
        },
        // Keep the prior result; failure must not delete it or the plan.
        data: { matchingStatus: "RUNNING", matchingRequestId: dto.requestId },
      });
      if (saved.count !== 1)
        throw new ConflictException("VISUAL_MATCH_CHANGED");
      return { replay: false, query: context.query };
    });
    if (!claim.replay)
      await this.searchAndSave(user, id, dto.requestId, claim.query, true);
    return this.get(user, id);
  }

  private async searchAndSave(
    user: AuthenticatedUser,
    id: string,
    requestId: string,
    query: string,
    refresh: boolean,
  ): Promise<SemanticMatches> {
    try {
      // Provider work happens outside the transaction and only after an explicit POST.
      const result = await this.semantic.search(user, query);
      const references: MatchReference[] = result.items.map(
        (item: MatchReference) => ({
          businessId: item.businessId,
          serviceId: item.serviceId,
          similarity: item.similarity,
          sourceUpdatedAt: new Date(item.sourceUpdatedAt).toISOString(),
          businessUpdatedAt: new Date(item.businessUpdatedAt).toISOString(),
        }),
      );
      return await this.locked(user, id, async (tx, context) => {
        const projected = await this.project(
          tx,
          references,
          context.acceptsTitle,
        );
        const accepted = references.filter((reference) =>
          projected.items.some(
            (item) =>
              item.serviceId === reference.serviceId &&
              item.businessId === reference.businessId,
          ),
        );
        const saved = await tx.mvpPhotoAnalysis.updateMany({
          where: {
            id,
            ownerId: user.id,
            status: "PLAN",
            expiresAt: { gt: new Date() },
            matchingStatus: "RUNNING",
            matchingRequestId: requestId,
          },
          data: {
            matchingStatus: "READY",
            matchingOutput: accepted.map((item) => ({ ...item })),
            matchingRequestId: refresh ? requestId : null,
          },
        });
        if (saved.count !== 1)
          throw new ConflictException("VISUAL_SESSION_CHANGED");
        return projected;
      });
    } catch (error) {
      await this.db.mvpPhotoAnalysis.updateMany({
        where: {
          id,
          ownerId: user.id,
          matchingStatus: "RUNNING",
          matchingRequestId: requestId,
        },
        data: {
          matchingStatus: "FAILED",
          matchingRequestId: refresh ? requestId : null,
          ...(refresh ? {} : { matchingOutput: Prisma.DbNull }),
        },
      });
      throw error;
    }
  }
}
