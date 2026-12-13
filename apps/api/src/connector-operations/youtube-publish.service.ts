/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  campaignLinks,
  createOrzellShareLink,
  hasAsciiControlCharacters,
} from "@beauty-platform/types";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { SharedServiceService } from "../discovery/shared-service.service.js";
import {
  campaignLinksEnabled,
  CampaignReferenceService,
} from "../growth/campaign-reference.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { IdempotencyService } from "../infrastructure/idempotency.service.js";
import { connectorJson } from "./connector-http.js";
import { YOUTUBE_CHANNEL_ID } from "./youtube.service.js";

const MAX_VIDEO_BYTES = 8 * 1024 * 1024;
export const YOUTUBE_ASSET_SHA256 = /^[0-9a-f]{64}$/;

function unavailable() {
  return new ServiceUnavailableException("YouTube private upload unavailable");
}

function record(raw: unknown) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw unavailable();
  return raw as Record<string, unknown>;
}

export interface YouTubePublishInput {
  approved: true;
  channelId: string;
  serviceId: string;
  professionalId?: string;
  campaignReference?: string;
  videoUrl: string;
  assetSha256: string;
  idempotencyKey: string;
  title: string;
  summary: string;
}

function config(businessId: string) {
  const originValue = process.env.ORZELL_PUBLIC_ORIGIN;
  const videoUrl = process.env.ORZELL_YOUTUBE_PILOT_VIDEO_URL;
  const assetSha256 = process.env.ORZELL_YOUTUBE_PILOT_VIDEO_SHA256;
  const categoryId = process.env.ORZELL_YOUTUBE_PILOT_CATEGORY_ID;
  if (
    process.env.ORZELL_YOUTUBE_PUBLISH_ENABLED !== "true" ||
    process.env.ORZELL_YOUTUBE_PILOT_BUSINESS_ID !== businessId ||
    !originValue ||
    !videoUrl ||
    !assetSha256 ||
    !YOUTUBE_ASSET_SHA256.test(assetSha256) ||
    !categoryId ||
    !/^[1-9][0-9]{0,2}$/.test(categoryId)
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
    return { videoUrl, assetSha256, categoryId, origin: origin.origin };
  } catch {
    throw unavailable();
  }
}

async function bytes(response: Response, limit: number) {
  if (!response.ok || !response.body) throw unavailable();
  const reader = response.body.getReader();
  const parts: Buffer[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw unavailable();
    }
    parts.push(Buffer.from(value));
  }
  if (!size) throw unavailable();
  return Buffer.concat(parts);
}

async function approvedVideo(url: string, digest: string) {
  try {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(12_000),
    });
    if (response.headers.get("content-type")?.split(";")[0] !== "video/mp4")
      throw unavailable();
    const video = await bytes(response, MAX_VIDEO_BYTES);
    if (createHash("sha256").update(video).digest("hex") !== digest)
      throw unavailable();
    return video;
  } catch {
    throw unavailable();
  }
}

async function upload(
  token: string,
  video: Buffer,
  snippet: Record<string, string>,
) {
  try {
    const response = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status&notifySubscribers=false",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          "x-upload-content-type": "video/mp4",
          "x-upload-content-length": String(video.byteLength),
        },
        body: JSON.stringify({ snippet, status: { privacyStatus: "private" } }),
      },
    );
    const location = response.headers.get("location");
    if (!response.ok || !location || location.length > 2048)
      throw unavailable();
    const target = new URL(location);
    if (
      target.origin !== "https://www.googleapis.com" ||
      target.pathname !== "/upload/youtube/v3/videos" ||
      target.username ||
      target.password ||
      target.hash ||
      target.searchParams.getAll("upload_id").length !== 1 ||
      !target.searchParams.get("upload_id")
    )
      throw unavailable();
    const result = await fetch(target, {
      method: "PUT",
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "video/mp4",
        "content-length": String(video.byteLength),
      },
      body: new Uint8Array(video),
    });
    return record(
      JSON.parse((await bytes(result, 256 * 1024)).toString("utf8")),
    );
  } catch {
    throw unavailable();
  }
}

@Injectable()
export class YouTubePublishService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    private readonly published: SharedServiceService,
    private readonly campaigns: CampaignReferenceService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
  ) {}

  async draft(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const { videoUrl, assetSha256 } = config(businessId);
    await this.connectors.getAccessToken(user, businessId, "YOUTUBE");
    return { businessId, videoUrl, assetSha256 };
  }

  async publish(
    user: AuthenticatedUser,
    businessId: string,
    input: YouTubePublishInput,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    const pilot = config(businessId);
    const title = input.title.trim();
    const summary = input.summary.trim();
    if (
      input.approved !== true ||
      !YOUTUBE_CHANNEL_ID.test(input.channelId) ||
      input.videoUrl !== pilot.videoUrl ||
      input.assetSha256 !== pilot.assetSha256 ||
      !title ||
      title.length > 100 ||
      hasAsciiControlCharacters(title) ||
      !summary ||
      summary.length > 1500 ||
      hasAsciiControlCharacters(summary.replace(/[\n\t]/g, ""))
    )
      throw new BadRequestException("Invalid YouTube private upload approval");

    const target = {
      businessId,
      serviceId: input.serviceId,
      professionalId: input.professionalId,
    };
    const offer = await this.published.resolve(target);
    if (!offer.professionals.length || !offer.locations.length)
      throw new BadRequestException("Shared booking target is unavailable");
    if (input.campaignReference) {
      campaignLinksEnabled();
      await this.campaigns.resolve(
        input.campaignReference,
        businessId,
        input.serviceId,
      );
    }
    const link = input.campaignReference
      ? campaignLinks.campaignShareLink(
          pilot.origin,
          target,
          input.campaignReference,
        )
      : createOrzellShareLink(pilot.origin, target);
    const snippet = {
      title,
      description: summary + "\n\n" + link,
      categoryId: pilot.categoryId,
    };

    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "YOUTUBE",
    );
    const channels = new URL("https://www.googleapis.com/youtube/v3/channels");
    channels.search = new URLSearchParams({
      part: "id",
      mine: "true",
      maxResults: "2",
      fields: "items(id),nextPageToken",
    }).toString();
    const profile = record(await connectorJson(channels, token));
    // videos.insert uses the grant's channel, so refuse ambiguous account grants.
    if (
      profile.nextPageToken != null ||
      !Array.isArray(profile.items) ||
      profile.items.length !== 1 ||
      record(profile.items[0]).id !== input.channelId
    )
      throw new BadRequestException(
        "YouTube upload channel could not be verified",
      );

    const scope = { businessId, channelId: input.channelId };
    const reservation = await this.idempotency.reserve(
      { businessId, actorId: user.id, operation: "YOUTUBE_PRIVATE_UPLOAD_V1" },
      input.idempotencyKey,
      JSON.stringify({
        ...scope,
        videoUrl: pilot.videoUrl,
        assetSha256: pilot.assetSha256,
        snippet,
      }),
    );
    if (reservation.statusCode === 201 && reservation.response)
      return reservation.response;
    if (reservation.statusCode !== null) throw unavailable();

    const video = await approvedVideo(pilot.videoUrl, pilot.assetSha256);
    if (
      token !==
      (await this.connectors.getAccessToken(user, businessId, "YOUTUBE"))
    )
      throw new ConflictException(
        "YouTube connection changed; review upload again",
      );
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "YOUTUBE_PRIVATE_UPLOAD_DISPATCH_APPROVED",
      resourceType: "YouTubeVideo",
      result: "SUCCEEDED",
    });
    const result = await upload(token, video, snippet);
    if (
      typeof result.id !== "string" ||
      !/^[A-Za-z0-9_-]{11}$/.test(result.id) ||
      record(result.snippet).channelId !== input.channelId ||
      record(result.status).privacyStatus !== "private"
    )
      throw unavailable();
    const receipt = {
      ...scope,
      state: "PRIVATE_UPLOAD_ACCEPTED" as const,
      videoId: result.id,
    };
    await this.idempotency.complete(reservation.id, 201, receipt);
    return receipt;
  }
}
