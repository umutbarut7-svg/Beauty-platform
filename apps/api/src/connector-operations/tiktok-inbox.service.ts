/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { hasAsciiControlCharacters } from "@beauty-platform/types";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { IdempotencyService } from "../infrastructure/idempotency.service.js";
import { connectorJson } from "./connector-http.js";

function unavailable() {
  return new ServiceUnavailableException("TikTok inbox upload unavailable");
}

function record(raw: unknown) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw unavailable();
  return raw as Record<string, unknown>;
}

function data(raw: unknown) {
  const response = record(raw);
  if (record(response.error).code !== "ok") throw unavailable();
  return record(response.data);
}

export interface TikTokInboxInput {
  videoUrl: string;
  approved: true;
  idempotencyKey: string;
}

function config(businessId: string) {
  const originValue = process.env.ORZELL_PUBLIC_ORIGIN;
  const videoUrl = process.env.ORZELL_TIKTOK_PILOT_VIDEO_URL;
  const openId = process.env.ORZELL_TIKTOK_PILOT_OPEN_ID;
  if (
    process.env.ORZELL_TIKTOK_INBOX_UPLOAD_ENABLED !== "true" ||
    process.env.ORZELL_TIKTOK_PILOT_BUSINESS_ID !== businessId ||
    !videoUrl ||
    !originValue ||
    !openId ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(openId)
  )
    throw unavailable();
  try {
    const url = new URL(videoUrl);
    const origin = new URL(originValue);
    if (
      url.protocol !== "https:" ||
      url.origin !== origin.origin ||
      (originValue !== origin.origin && originValue !== origin.origin + "/") ||
      url.href !== videoUrl ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/\.mp4$/i.test(url.pathname)
    )
      throw unavailable();
    return { videoUrl, openId };
  } catch {
    throw unavailable();
  }
}

@Injectable()
export class TikTokInboxService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
  ) {}

  private async creator(token: string, openId: string) {
    const url = new URL("https://open.tiktokapis.com/v2/user/info/");
    url.searchParams.set("fields", "open_id,display_name");
    const user = record(data(await connectorJson(url, token)).user);
    if (
      user.open_id !== openId ||
      typeof user.display_name !== "string" ||
      !user.display_name.trim() ||
      user.display_name.length > 500 ||
      hasAsciiControlCharacters(user.display_name)
    )
      throw new BadRequestException(
        "TikTok pilot creator could not be verified",
      );
    return user.display_name;
  }

  async draft(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const { videoUrl, openId } = config(businessId);
    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "TIKTOK",
    );
    return {
      businessId,
      videoUrl,
      displayName: await this.creator(token, openId),
    };
  }

  async upload(
    user: AuthenticatedUser,
    businessId: string,
    input: TikTokInboxInput,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const { videoUrl, openId } = config(businessId);
    if (input.approved !== true || input.videoUrl !== videoUrl)
      throw new BadRequestException("Invalid TikTok inbox upload approval");

    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "TIKTOK",
    );
    await this.creator(token, openId);
    const reservation = await this.idempotency.reserve(
      { businessId, actorId: user.id, operation: "TIKTOK_INBOX_UPLOAD_V1" },
      input.idempotencyKey,
      JSON.stringify({ openId, videoUrl }),
    );
    if (reservation.statusCode === 201 && reservation.response)
      return reservation.response;
    if (reservation.statusCode !== null) throw unavailable();

    if (
      token !==
      (await this.connectors.getAccessToken(user, businessId, "TIKTOK"))
    )
      throw new ConflictException(
        "TikTok connection changed; review upload again",
      );
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "TIKTOK_INBOX_UPLOAD_DISPATCH_APPROVED",
      resourceType: "TikTokInboxDraft",
      result: "SUCCEEDED",
    });
    const result = data(
      await connectorJson(
        new URL(
          "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",
        ),
        token,
        { source_info: { source: "PULL_FROM_URL", video_url: videoUrl } },
      ),
    );
    if (
      typeof result.publish_id !== "string" ||
      !/^[A-Za-z0-9_~.-]{1,64}$/.test(result.publish_id)
    )
      throw unavailable();
    const receipt = {
      businessId,
      publishId: result.publish_id,
      state: "INBOX_UPLOAD_ACCEPTED" as const,
    };
    await this.idempotency.complete(reservation.id, 201, receipt);
    return receipt;
  }
}
