import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  ConflictException,
  Get,
  Header,
  Inject,
  Injectable,
  Param,
  Post,
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsString,
  Matches,
  MaxLength,
} from "class-validator";
import {
  createOrzellShareLink,
  hasAsciiControlCharacters,
} from "@beauty-platform/types";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { SharedServiceService } from "../discovery/shared-service.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { connectorRequestJson } from "./connector-http.js";

const money = /^[1-9][0-9]{0,11}$/;
const customerId = /^[0-9]{10}$/;
const geoId = /^[1-9][0-9]{0,11}$/;
const unavailable = () =>
  new ServiceUnavailableException("Google Ads draft validation unavailable");

class SearchDraftProposal {
  @IsString() @Matches(customerId) accountId!: string;
  @IsString() @Matches(money) dailyBudgetMinor!: string;
  @IsString() @Matches(money) maximumCpcMinor!: string;
  @IsString() @Matches(geoId) geoTargetId!: string;
  @IsString() @MaxLength(80) exactKeyword!: string;
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  headlines!: string[];
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(2)
  @IsString({ each: true })
  @MaxLength(90, { each: true })
  descriptions!: string[];
  @IsBoolean() euPoliticalAdvertising!: boolean;
  @Equals(true) approved!: true;
}

class PausedSearchCampaign extends SearchDraftProposal {
  @Equals(true) createApproved!: true;
  @IsString() @Matches(/^[a-f0-9]{64}$/) validationFingerprint!: string;
}

const approvalLifetimeMs = 5 * 60_000;

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw unavailable();
  return input as Record<string, unknown>;
}

function textList(input: string[], count: number, limit: number) {
  if (!Array.isArray(input) || input.length !== count)
    throw new BadRequestException("Invalid advertisement creative");
  const values = input.map((value) =>
    typeof value === "string" ? value.trim() : "",
  );
  if (
    new Set(
      values.map((value) => value.normalize("NFKC").toLocaleLowerCase("tr-TR")),
    ).size !== count ||
    values.some(
      (value) =>
        !value || value.length > limit || hasAsciiControlCharacters(value),
    )
  )
    throw new BadRequestException("Invalid advertisement creative");
  return values.map((text) => ({ text }));
}

function searchOperations(
  input: SearchDraftProposal,
  campaignName: string,
  finalUrl: string,
) {
  const parent = `customers/${input.accountId}`;
  const budget = parent + "/campaignBudgets/-1";
  const campaign = parent + "/campaigns/-2";
  const adGroup = parent + "/adGroups/-3";
  const text =
    typeof input.exactKeyword === "string" ? input.exactKeyword.trim() : "";
  if (!text || text.length > 80 || hasAsciiControlCharacters(text))
    throw new BadRequestException("Invalid advertisement keyword");
  return [
    {
      campaignBudgetOperation: {
        create: {
          resourceName: budget,
          name: campaignName + " - Budget",
          deliveryMethod: "STANDARD",
          amountMicros: (BigInt(input.dailyBudgetMinor) * 10_000n).toString(),
          explicitlyShared: false,
        },
      },
    },
    {
      campaignOperation: {
        create: {
          resourceName: campaign,
          name: campaignName,
          advertisingChannelType: "SEARCH",
          status: "PAUSED",
          campaignBudget: budget,
          manualCpc: {},
          networkSettings: {
            targetGoogleSearch: true,
            targetSearchNetwork: false,
            targetContentNetwork: false,
            targetPartnerSearchNetwork: false,
          },
          containsEuPoliticalAdvertising: input.euPoliticalAdvertising
            ? "CONTAINS_EU_POLITICAL_ADVERTISING"
            : "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
        },
      },
    },
    {
      campaignCriterionOperation: {
        create: {
          campaign,
          location: {
            geoTargetConstant: "geoTargetConstants/" + input.geoTargetId,
          },
        },
      },
    },
    {
      adGroupOperation: {
        create: {
          resourceName: adGroup,
          name: campaignName,
          campaign,
          status: "PAUSED",
          type: "SEARCH_STANDARD",
          cpcBidMicros: (BigInt(input.maximumCpcMinor) * 10_000n).toString(),
        },
      },
    },
    {
      adGroupCriterionOperation: {
        create: {
          adGroup,
          status: "PAUSED",
          keyword: { text, matchType: "EXACT" },
        },
      },
    },
    {
      adGroupAdOperation: {
        create: {
          adGroup,
          status: "PAUSED",
          ad: {
            finalUrls: [finalUrl],
            responsiveSearchAd: {
              headlines: textList(input.headlines, 3, 30),
              descriptions: textList(input.descriptions, 2, 90),
            },
          },
        },
      },
    },
  ];
}

@Injectable()
export class GoogleAdsValidationService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    private readonly published: SharedServiceService,
    private readonly audit: AuditService,
  ) {}

  private pilot(businessId: string) {
    const {
      ORZELL_GOOGLE_ADS_SYNC_ENABLED: sync,
      ORZELL_GOOGLE_ADS_VALIDATE_ENABLED: validation,
      ORZELL_GOOGLE_ADS_PILOT_BUSINESS_ID: pilot,
      ORZELL_GOOGLE_ADS_API_VERSION: version,
      ORZELL_GOOGLE_ADS_DEVELOPER_TOKEN: developerToken,
      ORZELL_PUBLIC_ORIGIN: origin,
    } = process.env;
    return sync === "true" &&
      validation === "true" &&
      pilot === businessId &&
      version === "v26" &&
      developerToken &&
      /^[a-zA-Z0-9_-]{1,128}$/.test(developerToken) &&
      origin
      ? { origin, version, developerToken }
      : null;
  }

  async enabled(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    return { businessId, enabled: this.pilot(businessId) !== null };
  }

  private campaignEnabled(businessId: string, accountId: string) {
    return (
      process.env.ORZELL_GOOGLE_ADS_PAUSED_CREATE_ENABLED === "true" &&
      this.pilot(businessId) !== null &&
      customerId.test(accountId) &&
      process.env.ORZELL_GOOGLE_ADS_PAUSED_CREATE_ACCOUNT_ID === accountId
    );
  }

  private readDraft(businessId: string, draftId: string) {
    return this.db.growthCampaign.findFirst({
      where: {
        id: draftId,
        businessId,
        status: "DRAFT",
        channels: { equals: ["GOOGLE_ADS"] },
        qualificationRules: { path: ["kind"], equals: "ORZELL_AD_DRAFT_V1" },
      },
      select: {
        name: true,
        currency: true,
        budgetMinor: true,
        qualificationRules: true,
      },
    });
  }

  private async saveState(
    businessId: string,
    draftId: string,
    draft: NonNullable<
      Awaited<ReturnType<GoogleAdsValidationService["readDraft"]>>
    >,
    state: Prisma.InputJsonObject,
  ) {
    const details = record(draft.qualificationRules);
    const result = await this.db.growthCampaign.updateMany({
      where: {
        businessId,
        id: draftId,
        status: "DRAFT",
        channels: { equals: ["GOOGLE_ADS"] },
        name: draft.name,
        currency: draft.currency,
        budgetMinor: draft.budgetMinor,
        qualificationRules: { equals: details as Prisma.InputJsonObject },
      },
      data: {
        qualificationRules: {
          ...(details as Prisma.InputJsonObject),
          googlePausedCampaign: state,
        },
      },
    });
    if (result.count !== 1)
      throw new ConflictException(
        "Google Ads draft changed; check saved state",
      );
  }

  async status(user: AuthenticatedUser, businessId: string, draftId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const draft = await this.readDraft(businessId, draftId);
    if (!draft)
      throw new NotFoundException("Eligible Google Ads draft unavailable");
    const state = record(draft.qualificationRules).googlePausedCampaign;
    if (!state) return { businessId, draftId, status: "NOT_SENT" };
    const saved = record(state);
    if (saved.status === "VALIDATED")
      return { businessId, draftId, status: "NOT_SENT" };
    if (saved.status === "CREATED_PAUSED")
      return {
        businessId,
        draftId,
        status: saved.status,
        accountId: saved.accountId,
        campaignId: saved.campaignId,
      };
    return {
      businessId,
      draftId,
      status: "CHECK_PROVIDER",
      accountId: saved.accountId,
    };
  }

  async validate(
    user: AuthenticatedUser,
    businessId: string,
    draftId: string,
    input: SearchDraftProposal,
  ) {
    return this.submit(user, businessId, draftId, input);
  }

  async createPaused(
    user: AuthenticatedUser,
    businessId: string,
    draftId: string,
    input: PausedSearchCampaign,
  ) {
    if (input.createApproved !== true)
      throw new BadRequestException("Creation confirmation required");
    if (!/^[a-f0-9]{64}$/.test(input.validationFingerprint))
      throw new BadRequestException("Invalid validation fingerprint");
    return this.submit(
      user,
      businessId,
      draftId,
      input,
      input.validationFingerprint,
    );
  }

  private async submit(
    user: AuthenticatedUser,
    businessId: string,
    draftId: string,
    input: SearchDraftProposal,
    createFingerprint?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const config = this.pilot(businessId);
    if (!config) throw unavailable();
    if (
      input.approved !== true ||
      typeof input.euPoliticalAdvertising !== "boolean" ||
      !customerId.test(input.accountId) ||
      !money.test(input.dailyBudgetMinor) ||
      !money.test(input.maximumCpcMinor) ||
      !geoId.test(input.geoTargetId)
    )
      throw new BadRequestException("Invalid proposal or confirmation");

    const createEnabled = this.campaignEnabled(businessId, input.accountId);
    if (createFingerprint !== undefined && !createEnabled) throw unavailable();
    const draft = await this.readDraft(businessId, draftId);
    const details = draft?.qualificationRules;
    const serviceId: unknown =
      details &&
      typeof details === "object" &&
      !Array.isArray(details) &&
      "serviceId" in details
        ? details.serviceId
        : undefined;
    if (
      !draft ||
      draft.currency !== "TRY" ||
      typeof draft.budgetMinor !== "bigint" ||
      typeof serviceId !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(serviceId)
    )
      throw new NotFoundException("Eligible Google Ads draft unavailable");
    if (
      BigInt(input.dailyBudgetMinor) > draft.budgetMinor ||
      BigInt(input.maximumCpcMinor) > BigInt(input.dailyBudgetMinor)
    )
      throw new BadRequestException("Proposal exceeds the draft budget");

    const target = { businessId, serviceId };
    const offer = await this.published.resolve(target);
    if (!offer.locations.length || !offer.professionals.length)
      throw new NotFoundException("Published booking target unavailable");
    const body = {
      validateOnly: true,
      partialFailure: false,
      mutateOperations: searchOperations(
        input,
        draft.name,
        createOrzellShareLink(config.origin, target),
      ),
    };

    const createRequested = createFingerprint !== undefined;
    const fingerprint = createHash("sha256")
      .update(
        JSON.stringify([
          businessId,
          draftId,
          user.id,
          draft.currency,
          draft.budgetMinor.toString(),
          config.version,
          body,
        ]),
      )
      .digest("hex");
    const previousState = record(details).googlePausedCampaign;
    const previous = previousState ? record(previousState) : null;
    if (
      createRequested &&
      (previous?.status !== "VALIDATED" ||
        previous.fingerprint !== fingerprint ||
        createFingerprint !== fingerprint ||
        typeof previous.expiresAt !== "number" ||
        previous.expiresAt <= Date.now())
    )
      throw new ConflictException(
        "Fresh Google Ads validation required; check saved state",
      );
    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "GOOGLE_ADS",
    );
    const parent = `https://googleads.googleapis.com/${config.version}/customers/${input.accountId}`;
    const headers = {
      authorization: `Bearer ${token}`,
      "developer-token": config.developerToken,
      "content-type": "application/json",
    };
    const result = record(
      await connectorRequestJson(new URL(parent + "/googleAds:search"), {
        method: "POST",
        headers,
        body: JSON.stringify({
          query:
            "SELECT customer.id, customer.currency_code, customer.manager FROM customer LIMIT 1",
        }),
      }),
    );
    if (!Array.isArray(result.results) || result.results.length !== 1)
      throw unavailable();
    const account = record(record(result.results[0]).customer);
    if (
      account.id !== input.accountId ||
      account.currencyCode !== draft.currency ||
      account.manager === true ||
      (account.manager !== false && account.manager !== undefined)
    )
      throw new BadRequestException(
        "Google Ads account scope or currency mismatch",
      );

    if (createRequested) {
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "growth:manage",
      );
      if (
        !this.campaignEnabled(businessId, input.accountId) ||
        typeof previous?.expiresAt !== "number" ||
        previous.expiresAt <= Date.now()
      )
        throw unavailable();
      const reservation = {
        status: "SENDING",
        accountId: input.accountId,
        fingerprint,
      };
      await this.saveState(businessId, draftId, draft, reservation);

      const written = record(
        await connectorRequestJson(new URL(parent + "/googleAds:mutate"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            ...body,
            validateOnly: false,
          }),
        }),
      );
      const responses = written.mutateOperationResponses;
      if (
        !Array.isArray(responses) ||
        responses.length !== body.mutateOperations.length ||
        written.partialFailureError
      )
        throw unavailable();

      const campaignResult = record(record(responses[1]).campaignResult);
      const groupResult = record(record(responses[3]).adGroupResult);
      const adResult = record(record(responses[5]).adGroupAdResult);
      const root = `customers/${input.accountId}`;
      const campaignId =
        typeof campaignResult.resourceName === "string"
          ? new RegExp(`^${root}/campaigns/([1-9][0-9]*)$`).exec(
              campaignResult.resourceName,
            )?.[1]
          : undefined;
      const groupId =
        typeof groupResult.resourceName === "string"
          ? new RegExp(`^${root}/adGroups/([1-9][0-9]*)$`).exec(
              groupResult.resourceName,
            )?.[1]
          : undefined;
      if (
        !campaignId ||
        !groupId ||
        typeof adResult.resourceName !== "string" ||
        !new RegExp(`^${root}/adGroupAds/${groupId}~[1-9][0-9]*$`).test(
          adResult.resourceName,
        )
      )
        throw unavailable();

      const readback = record(
        await connectorRequestJson(new URL(parent + "/googleAds:search"), {
          method: "POST",
          headers,
          body: JSON.stringify({
            query: `SELECT campaign.resource_name, campaign.status, ad_group.resource_name, ad_group.status, ad_group_ad.resource_name, ad_group_ad.status FROM ad_group_ad WHERE ad_group_ad.resource_name = '${adResult.resourceName}' LIMIT 1`,
          }),
        }),
      );
      if (!Array.isArray(readback.results) || readback.results.length !== 1)
        throw unavailable();
      const row = record(readback.results[0]);
      const campaign = record(row.campaign);
      const group = record(row.adGroup);
      const ad = record(row.adGroupAd);
      if (
        campaign.resourceName !== campaignResult.resourceName ||
        group.resourceName !== groupResult.resourceName ||
        ad.resourceName !== adResult.resourceName ||
        campaign.status !== "PAUSED" ||
        group.status !== "PAUSED" ||
        ad.status !== "PAUSED"
      )
        throw unavailable();
      const saved = await this.readDraft(businessId, draftId);
      if (!saved) throw unavailable();
      const status = "CREATED_PAUSED" as const;
      await this.saveState(businessId, draftId, saved, {
        ...reservation,
        status,
        campaignId,
      });
      await this.audit.record({
        businessId,
        actorId: user.id,
        actorType: user.role,
        resourceType: "GrowthCampaign",
        resourceId: draftId,
        action: "growth.google_ads_draft.created_paused",
        result: "SUCCEEDED",
      });
      return {
        businessId,
        draftId,
        accountId: input.accountId,
        campaignId,
        status,
      };
    }

    const verified = record(
      await connectorRequestJson(new URL(parent + "/googleAds:mutate"), {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      }),
    );
    if (
      Object.keys(verified).some((key) => key !== "mutateOperationResponses") ||
      ("mutateOperationResponses" in verified &&
        (!Array.isArray(verified.mutateOperationResponses) ||
          verified.mutateOperationResponses.length !== 0))
    )
      throw unavailable();

    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      resourceType: "GrowthCampaign",
      resourceId: draftId,
      action: "growth.google_ads_draft.validated",
      result: "SUCCEEDED",
    });
    const validationFingerprint =
      createEnabled && (!previous || previous.status === "VALIDATED")
        ? fingerprint
        : undefined;
    if (validationFingerprint) {
      await this.saveState(businessId, draftId, draft, {
        status: "VALIDATED",
        fingerprint,
        expiresAt: Date.now() + approvalLifetimeMs,
      });
    }
    return {
      businessId,
      draftId,
      accountId: input.accountId,
      status: "VALIDATED_ONLY" as const,
      validationFingerprint,
    };
  }
}

@Controller("businesses/:businessId/connectors/google-ads/draft-validation")
@Throttle({ default: { limit: 4, ttl: 60_000 } })
export class GoogleAdsValidationController {
  constructor(private readonly service: GoogleAdsValidationService) {}
  @Get()
  @Header("Cache-Control", "no-store")
  enabled(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.enabled(user, businessId);
  }
  @Post(":draftId")
  @Header("Cache-Control", "no-store")
  validate(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("draftId", ResourceIdPipe) draftId: string,
    @Body() input: SearchDraftProposal,
  ) {
    return this.service.validate(user, businessId, draftId, input);
  }
  @Get(":draftId/paused-campaign")
  @Header("Cache-Control", "no-store")
  status(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("draftId", ResourceIdPipe) draftId: string,
  ) {
    return this.service.status(user, businessId, draftId);
  }

  @Post(":draftId/paused-campaign")
  @Header("Cache-Control", "no-store")
  createPaused(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Param("draftId", ResourceIdPipe) draftId: string,
    @Body() input: PausedSearchCampaign,
  ) {
    return this.service.createPaused(user, businessId, draftId, input);
  }
}
