/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  hasAsciiControlCharacters,
  tiktokDirect,
} from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { tiktokDirectAsset } from "../connectors/tiktok-direct-config.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { IdempotencyService } from "../infrastructure/idempotency.service.js";
import { connectorJson } from "./connector-http.js";

const ORIGIN = "https://open.tiktokapis.com";
const OPERATION = "TIKTOK_DIRECT_POST_V1";
const keyPattern = /^[A-Za-z0-9._:-]{8,128}$/;
const receiptPattern = /^[A-Za-z0-9._~-]{1,64}$/;

function unavailable() {
  return new ServiceUnavailableException("TikTok Direct Post unavailable");
}

function record(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw unavailable();
  return raw as Record<string, unknown>;
}

function providerData(raw: unknown) {
  const result = record(raw);
  if (record(result.error).code !== "ok") throw unavailable();
  return record(result.data);
}

function digest(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export type TikTokDirectInput = tiktokDirect.ExportOptions & {
  reviewId: string;
  idempotencyKey: string;
};

@Injectable()
export class TikTokDirectService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
  ) {}

  private async grant(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const asset = tiktokDirectAsset(businessId);
    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "TIKTOK_DIRECT",
    );
    const url = new URL("/v2/user/info/?fields=open_id", ORIGIN);
    const data = providerData(await connectorJson(url, token));
    if (record(data.user).open_id !== asset.openId)
      throw new BadRequestException(
        "TikTok Direct Post creator could not be verified",
      );
    return { asset, token };
  }

  private async review(user: AuthenticatedUser, businessId: string) {
    const { asset, token } = await this.grant(user, businessId);
    const url = new URL("/v2/post/publish/creator_info/query/", ORIGIN);
    const creator = providerData(await connectorJson(url, token, {}));
    const {
      creator_nickname: displayName,
      privacy_level_options: options,
      comment_disabled: commentDisabled,
      duet_disabled: duetDisabled,
      stitch_disabled: stitchDisabled,
      max_video_post_duration_sec: maxDuration,
    } = creator;
    if (
      typeof displayName !== "string" ||
      !displayName.trim() ||
      displayName.length > 500 ||
      hasAsciiControlCharacters(displayName) ||
      !Array.isArray(options) ||
      !options.length ||
      options.length > 4 ||
      options.some((option) => !tiktokDirect.isPrivacy(option)) ||
      new Set(options).size !== options.length ||
      typeof commentDisabled !== "boolean" ||
      typeof duetDisabled !== "boolean" ||
      typeof stitchDisabled !== "boolean" ||
      typeof maxDuration !== "number" ||
      !Number.isSafeInteger(maxDuration) ||
      maxDuration < 1
    )
      throw unavailable();
    if (asset.durationSeconds > maxDuration)
      throw new BadRequestException(
        "Video exceeds the creator's TikTok duration limit",
      );
    const fields: Omit<tiktokDirect.ExportDraft, "reviewId"> = {
      businessId,
      displayName,
      videoUrl: asset.videoUrl,
      durationSeconds: asset.durationSeconds,
      privacyOptions: options,
      commentDisabled,
      duetDisabled,
      stitchDisabled,
    };
    const reviewId = digest(JSON.stringify([user.id, asset.openId, fields]));
    return { token, creatorId: asset.openId, draft: { ...fields, reviewId } };
  }

  async draft(user: AuthenticatedUser, businessId: string) {
    return (await this.review(user, businessId)).draft;
  }

  async publish(
    user: AuthenticatedUser,
    businessId: string,
    input: TikTokDirectInput,
  ) {
    if (!keyPattern.test(input.idempotencyKey))
      throw new BadRequestException("Invalid TikTok publication key");
    const { token, creatorId, draft } = await this.review(user, businessId);
    if (
      input.reviewId !== draft.reviewId ||
      !tiktokDirect.canPublish(draft, input)
    )
      throw new ConflictException(
        "TikTok draft or creator settings changed; review the export",
      );
    const postInfo = {
      title: input.title,
      privacy_level: input.privacy,
      disable_comment: !input.allowComment,
      disable_duet: !input.allowDuet,
      disable_stitch: !input.allowStitch,
      brand_organic_toggle: input.ownBrand,
      brand_content_toggle: input.brandedContent,
      is_aigc: input.aiGenerated,
    };
    const content = {
      post_info: postInfo,
      source_info: { source: "PULL_FROM_URL", video_url: draft.videoUrl },
    };
    const scope = { businessId, actorId: user.id, operation: OPERATION };
    const reservation = await this.idempotency.reserve(
      scope,
      input.idempotencyKey,
      JSON.stringify({ creatorId, reviewId: draft.reviewId, content }),
    );
    if (reservation.statusCode === 202 && reservation.response)
      return { businessId, status: "REQUESTED" as const };
    if (reservation.statusCode !== null)
      throw new ConflictException("Invalid TikTok Direct Post receipt");
    const current = await this.grant(user, businessId);
    if (
      current.token !== token ||
      current.asset.openId !== creatorId ||
      current.asset.videoUrl !== draft.videoUrl
    )
      throw new ConflictException(
        "TikTok connection or video changed; review the export",
      );
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "TIKTOK_DIRECT_POST_DISPATCH_APPROVED",
      resourceType: "TikTokDirectPost",
      result: "SUCCEEDED",
    });
    const url = new URL("/v2/post/publish/video/init/", ORIGIN);
    const result = providerData(await connectorJson(url, token, content));
    const publishId = result.publish_id;
    if (typeof publishId !== "string" || !receiptPattern.test(publishId))
      throw unavailable();
    await this.idempotency.complete(reservation.id, 202, {
      publishId,
      creatorId,
    });
    return { businessId, status: "REQUESTED" as const };
  }

  async status(user: AuthenticatedUser, businessId: string, key: string) {
    if (!keyPattern.test(key))
      throw new BadRequestException("Invalid TikTok publication key");
    const { asset, token } = await this.grant(user, businessId);
    const receipt = await this.db.idempotencyRecord.findUnique({
      where: {
        businessId_actorId_operation_keyHash: {
          businessId,
          actorId: user.id,
          operation: OPERATION,
          keyHash: digest(key),
        },
      },
      select: { expiresAt: true, statusCode: true, response: true },
    });
    if (
      !receipt ||
      receipt.statusCode !== 202 ||
      receipt.expiresAt <= new Date()
    )
      throw new NotFoundException("TikTok Direct Post receipt unavailable");
    const { publishId, creatorId } = record(receipt.response);
    if (
      creatorId !== asset.openId ||
      typeof publishId !== "string" ||
      !receiptPattern.test(publishId)
    )
      throw new NotFoundException("TikTok Direct Post receipt unavailable");
    const result = providerData(
      await connectorJson(
        new URL("/v2/post/publish/status/fetch/", ORIGIN),
        token,
        { publish_id: publishId },
      ),
    );
    if (
      result.status !== "PROCESSING_DOWNLOAD" &&
      result.status !== "PUBLISH_COMPLETE" &&
      result.status !== "FAILED"
    )
      throw unavailable();
    return { businessId, status: result.status };
  }
}
