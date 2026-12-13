/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  Post,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Equals, IsString, Matches } from "class-validator";
import { hasAsciiControlCharacters } from "@beauty-platform/types";
import type { Prisma } from "@prisma/client";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { connectorJson } from "./connector-http.js";

class Approval {
  @IsString() @Matches(/^[0-9]{1,32}$/) expectedAccountId!: string;
  @Equals(true) approved!: true;
  @Equals("NO_SPECIAL_AD_CATEGORY")
  categoryDeclaration!: "NO_SPECIAL_AD_CATEGORY";
}

const remoteId = /^[0-9]{1,32}$/;
const unavailable = () =>
  new ServiceUnavailableException("Meta Ads campaign draft unavailable");
const fields = {
  name: true,
  currency: true,
  qualificationRules: true,
} as const;
type Draft = Prisma.GrowthCampaignGetPayload<{ select: typeof fields }>;

type ShellState =
  | { status: "SENDING"; accountId: string }
  | { status: "CREATED_PAUSED"; accountId: string; campaignId: string };

function object(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function shell(value: unknown): ShellState | null {
  const row = object(value);
  if (
    !row ||
    typeof row.accountId !== "string" ||
    !remoteId.test(row.accountId)
  )
    return null;
  if (row.status === "SENDING")
    return { status: "SENDING", accountId: row.accountId };
  if (
    row.status === "CREATED_PAUSED" &&
    typeof row.campaignId === "string" &&
    remoteId.test(row.campaignId)
  )
    return {
      status: "CREATED_PAUSED",
      accountId: row.accountId,
      campaignId: row.campaignId,
    };
  return null;
}

@Injectable()
export class MetaAdsDraftService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    private readonly audit: AuditService,
  ) {}

  private pilot(businessId: string) {
    const {
      ORZELL_META_ADS_DRAFT_ENABLED,
      ORZELL_META_ADS_DRAFT_PILOT_BUSINESS_ID,
      ORZELL_META_ADS_DRAFT_PILOT_ACCOUNT_ID: accountId,
      ORZELL_META_GRAPH_VERSION: version,
    } = process.env;
    return ORZELL_META_ADS_DRAFT_ENABLED === "true" &&
      ORZELL_META_ADS_DRAFT_PILOT_BUSINESS_ID === businessId &&
      accountId &&
      remoteId.test(accountId) &&
      version === "v27.0"
      ? { accountId, version }
      : null;
  }

  private async read(
    db: Pick<PrismaService, "growthCampaign">,
    businessId: string,
    draftId: string,
  ) {
    const row: Draft | null = await db.growthCampaign.findFirst({
      where: {
        businessId,
        id: draftId,
        status: "DRAFT",
        channels: { equals: ["META"] },
        qualificationRules: { path: ["kind"], equals: "ORZELL_AD_DRAFT_V1" },
      },
      select: fields,
    });
    const details = object(row?.qualificationRules);
    if (
      !row ||
      !details ||
      !row.name.trim() ||
      row.name.length > 100 ||
      hasAsciiControlCharacters(row.name)
    )
      throw new NotFoundException(
        "Eligible Meta advertisement draft unavailable",
      );
    const stored = details.metaCampaignShell;
    const state = shell(stored);
    if (stored !== undefined && !state)
      throw new ConflictException("Meta campaign draft requires manual review");
    return { row, details, state };
  }

  async status(user: AuthenticatedUser, businessId: string, draftId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const config = this.pilot(businessId);
    const { state } = await this.read(this.db, businessId, draftId);
    return { businessId, draftId, accountId: config?.accountId ?? null, state };
  }

  async create(
    user: AuthenticatedUser,
    businessId: string,
    draftId: string,
    input: Approval,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const config = this.pilot(businessId);
    if (
      !config ||
      config.accountId !== input.expectedAccountId ||
      input.approved !== true ||
      input.categoryDeclaration !== "NO_SPECIAL_AD_CATEGORY"
    )
      throw unavailable();
    const { row, state } = await this.read(this.db, businessId, draftId);
    if (
      state?.status === "CREATED_PAUSED" &&
      state.accountId === config.accountId
    )
      return { businessId, draftId, ...state };
    if (state)
      throw new ConflictException("Meta campaign draft requires manual review");
    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "META_ADS_WRITE",
    );
    const graph = `https://graph.facebook.com/${config.version}`;
    const accountUrl = new URL(`${graph}/act_${config.accountId}`);
    accountUrl.searchParams.set("fields", "id,account_id,currency");
    const account = object(await connectorJson(accountUrl, token));
    if (
      !account ||
      account.id !== "act_" + config.accountId ||
      account.account_id !== config.accountId ||
      account.currency !== row.currency
    )
      throw unavailable();

    const where = { businessId_id: { businessId, id: draftId } };
    const proposed: ShellState = {
      status: "SENDING",
      accountId: config.accountId,
    };
    await this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"ORZELL_META_CAMPAIGN_SHELL:" + businessId + ":" + draftId}, 0))::text`;
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "growth:manage",
        tx,
      );
      const fresh = await this.read(tx, businessId, draftId);
      if (
        fresh.state ||
        fresh.row.name !== row.name ||
        fresh.row.currency !== row.currency
      )
        throw new ConflictException(
          "Meta campaign draft changed; check the saved state",
        );
      await tx.growthCampaign.update({
        where,
        data: {
          qualificationRules: {
            ...fresh.details,
            metaCampaignShell: proposed,
          } as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          resourceType: "GrowthCampaign",
          resourceId: draftId,
          action: "growth.meta_campaign_shell.approved",
          result: "SUCCEEDED",
        },
        tx,
      );
    });

    if (
      this.pilot(businessId)?.accountId !== config.accountId ||
      token !==
        (await this.connectors.getAccessToken(
          user,
          businessId,
          "META_ADS_WRITE",
        ))
    )
      throw unavailable();

    // Never retry a create after reserving it. If Graph or the receipt check fails,
    // retain SENDING for operator reconciliation rather than creating another shell.
    const written = object(
      await connectorJson(
        new URL(`${graph}/act_${config.accountId}/campaigns`),
        token,
        {
          name: row.name,
          objective: "OUTCOME_TRAFFIC",
          status: "PAUSED",
          special_ad_categories: [],
          is_adset_budget_sharing_enabled: false,
        },
      ),
    );
    if (
      !written ||
      typeof written.id !== "string" ||
      !remoteId.test(written.id)
    )
      throw unavailable();
    const verifyUrl = new URL(`${graph}/${written.id}`);
    verifyUrl.searchParams.set("fields", "id,account_id,status,objective");
    const receipt = object(await connectorJson(verifyUrl, token));
    if (
      !receipt ||
      receipt.id !== written.id ||
      receipt.account_id !== config.accountId ||
      receipt.status !== "PAUSED" ||
      receipt.objective !== "OUTCOME_TRAFFIC"
    )
      throw unavailable();
    const verified: ShellState = {
      status: "CREATED_PAUSED",
      accountId: config.accountId,
      campaignId: written.id,
    };
    await this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      const fresh = await this.read(tx, businessId, draftId);
      if (
        fresh.state?.status !== "SENDING" ||
        fresh.state.accountId !== config.accountId
      )
        throw new ConflictException(
          "Meta campaign draft requires manual review",
        );
      await tx.growthCampaign.update({
        where,
        data: {
          qualificationRules: {
            ...fresh.details,
            metaCampaignShell: verified,
          } as Prisma.InputJsonValue,
        },
      });
      await this.audit.record(
        {
          businessId,
          actorId: user.id,
          actorType: user.role,
          resourceType: "GrowthCampaign",
          resourceId: draftId,
          action: "growth.meta_campaign_shell.created_paused",
          result: "SUCCEEDED",
        },
        tx,
      );
    });
    return { businessId, draftId, ...verified };
  }
}

@Controller("businesses/:businessId/connectors/meta-ads/drafts/:draftId")
@Throttle({ default: { limit: 4, ttl: 60_000 } })
export class MetaAdsDraftController {
  constructor(private readonly service: MetaAdsDraftService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("draftId", ResourceIdPipe) draftId: string,
  ) {
    return this.service.status(user, businessId, draftId);
  }

  @Post()
  @Header("Cache-Control", "no-store")
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("draftId", ResourceIdPipe) draftId: string,
    @Body() approval: Approval,
  ) {
    return this.service.create(user, businessId, draftId, approval);
  }
}
