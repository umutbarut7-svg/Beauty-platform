/* eslint-disable @typescript-eslint/consistent-type-imports */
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
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { SharedServiceService } from "../discovery/shared-service.service.js";
import {
  campaignLinksEnabled,
  CampaignReferenceService,
} from "../growth/campaign-reference.service.js";
import { AuditService } from "../infrastructure/audit.service.js";
import { IdempotencyService } from "../infrastructure/idempotency.service.js";
import { connectorJson } from "./connector-http.js";

export const META_ID = /^[0-9]{1,32}$/;
const unavailable = () =>
  new ServiceUnavailableException("Meta Business operation unavailable");

export interface MetaPublishInput {
  pageId: string;
  serviceId: string;
  professionalId?: string;
  campaignReference?: string;
  summary: string;
  approved: boolean;
  idempotencyKey: string;
}

type InstagramTarget = MetaPublishInput & { instagramId: string };
export interface InstagramPublishInput extends InstagramTarget {
  imageUrl: string;
}
export interface InstagramReelInput extends InstagramTarget {
  videoUrl: string;
}
type InstagramMedia =
  { image_url: string } | { video_url: string; media_type: "REELS" };

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw unavailable();
  return value as Record<string, unknown>;
}

function graph(path: string) {
  const version = process.env.ORZELL_META_GRAPH_VERSION;
  if (!version || !/^v[1-9][0-9]\.0$/.test(version)) throw unavailable();
  return new URL(`https://graph.facebook.com/${version}/${path}`);
}

@Injectable()
export class MetaBusinessOperations {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
    private readonly published: SharedServiceService,
    private readonly campaigns: CampaignReferenceService,
    private readonly idempotency: IdempotencyService,
    private readonly audit: AuditService,
  ) {}

  private async token(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    if (process.env.ORZELL_META_SYNC_ENABLED !== "true") throw unavailable();
    return this.connectors.getAccessToken(user, businessId, "META");
  }

  private async pageList(token: string, cursor?: string, includeToken = false) {
    const instagram =
      process.env.ORZELL_META_INSTAGRAM_DISCOVERY_ENABLED === "true";
    const fields = ["id", "name", "tasks"];
    if (includeToken) fields.push("access_token");
    if (instagram) fields.push("instagram_business_account{id}");
    const url = graph("me/accounts");
    url.search = new URLSearchParams({
      fields: fields.join(","),
      limit: "25",
      ...(cursor ? { after: cursor } : {}),
    }).toString();
    const data = record(await connectorJson(url, token));
    if (!Array.isArray(data.data) || data.data.length > 25) throw unavailable();
    const seen = new Set<string>();
    const items = data.data.map((item) => {
      const page = record(item);
      const { id, name, tasks } = page;
      if (
        typeof id !== "string" ||
        !META_ID.test(id) ||
        seen.has(id) ||
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 500 ||
        hasAsciiControlCharacters(name) ||
        !Array.isArray(tasks) ||
        tasks.length > 30 ||
        tasks.some((task) => typeof task !== "string")
      )
        throw unavailable();
      seen.add(id);
      const instagramId =
        instagram && page.instagram_business_account != null
          ? record(page.instagram_business_account).id
          : null;
      if (
        instagramId !== null &&
        (typeof instagramId !== "string" || !META_ID.test(instagramId))
      )
        throw unavailable();
      const pageToken = includeToken ? page.access_token : undefined;
      if (
        pageToken !== undefined &&
        (typeof pageToken !== "string" || !/^[!-~]{1,8192}$/.test(pageToken))
      )
        throw unavailable();
      return {
        id,
        name,
        canPublish: tasks.includes("CREATE_CONTENT"),
        instagramId,
        pageToken,
      };
    });
    const paging = data.paging === undefined ? null : record(data.paging);
    // Use only the cursor. Provider-supplied continuation URLs can contain access tokens.
    const nextCursor = paging?.next ? record(paging.cursors).after : null;
    if (
      nextCursor !== null &&
      (typeof nextCursor !== "string" ||
        !nextCursor ||
        nextCursor.length > 512 ||
        hasAsciiControlCharacters(nextCursor) ||
        nextCursor === cursor)
    )
      throw unavailable();
    return { items, nextCursor };
  }

  async pages(user: AuthenticatedUser, businessId: string, cursor?: string) {
    const token = await this.token(user, businessId);
    const { items, nextCursor } = await this.pageList(token, cursor);
    return {
      businessId,
      items: items.map(({ id, name, canPublish, instagramId }) => ({
        id,
        name,
        canPublish,
        instagramId,
      })),
      nextCursor,
    };
  }

  private async pageToken(token: string, pageId: string) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 10; page++) {
      const { items, nextCursor } = await this.pageList(token, cursor, true);
      const match = items.find(({ id }) => id === pageId);
      if (match) {
        if (!match.canPublish || !match.pageToken)
          throw new BadRequestException(
            "Facebook page publication permission unavailable",
          );
        return match.pageToken;
      }
      if (!nextCursor || seen.has(nextCursor)) break;
      seen.add(nextCursor);
      cursor = nextCursor;
    }
    throw new BadRequestException("Facebook page could not be verified");
  }

  private instagramAsset(businessId: string, reel = false) {
    if (
      process.env.ORZELL_META_INSTAGRAM_PUBLISH_ENABLED !== "true" ||
      process.env.ORZELL_META_INSTAGRAM_DISCOVERY_ENABLED !== "true" ||
      (reel && process.env.ORZELL_META_INSTAGRAM_REELS_ENABLED !== "true") ||
      process.env.ORZELL_INSTAGRAM_PILOT_BUSINESS_ID !== businessId
    )
      throw unavailable();
    const configured = reel
      ? process.env.ORZELL_INSTAGRAM_PILOT_REEL_URL
      : process.env.ORZELL_INSTAGRAM_PILOT_IMAGE_URL;
    const publicOrigin = process.env.ORZELL_PUBLIC_ORIGIN;
    if (!configured || !publicOrigin) throw unavailable();
    try {
      const asset = new URL(configured);
      const extension = reel ? /\.(?:mp4|mov)$/i : /\.jpe?g$/i;
      const origin = new URL(publicOrigin);
      if (
        asset.protocol !== "https:" ||
        asset.origin !== origin.origin ||
        asset.username ||
        asset.password ||
        asset.search ||
        asset.hash ||
        asset.href !== configured ||
        !extension.test(asset.pathname)
      )
        throw unavailable();
      return asset.href;
    } catch {
      throw unavailable();
    }
  }

  async instagramDraft(user: AuthenticatedUser, businessId: string) {
    const imageUrl = this.instagramAsset(businessId);
    await this.token(user, businessId);
    return { businessId, imageUrl };
  }

  async instagramReelDraft(user: AuthenticatedUser, businessId: string) {
    const videoUrl = this.instagramAsset(businessId, true);
    await this.token(user, businessId);
    return { businessId, videoUrl };
  }

  private async verifyInstagramTarget(
    token: string,
    pageId: string,
    instagramId: string,
  ) {
    const seen = new Set<string>();
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const { items, nextCursor } = await this.pageList(token, cursor, true);
      const match = items.find(({ id }) => id === pageId);
      if (match) {
        if (
          match.canPublish &&
          match.instagramId === instagramId &&
          match.pageToken
        )
          return match.pageToken;
        break;
      }
      if (!nextCursor || seen.has(nextCursor)) break;
      seen.add(nextCursor);
      cursor = nextCursor;
    }
    throw new BadRequestException(
      "Instagram publication target could not be verified",
    );
  }

  async publishInstagram(
    user: AuthenticatedUser,
    businessId: string,
    input: InstagramPublishInput,
  ) {
    const asset = this.instagramAsset(businessId);
    if (input.imageUrl !== asset)
      throw new BadRequestException("Invalid Instagram publication approval");
    return this.publishInstagramMedia(user, businessId, input, {
      image_url: asset,
    });
  }

  async publishInstagramReel(
    user: AuthenticatedUser,
    businessId: string,
    input: InstagramReelInput,
  ) {
    const asset = this.instagramAsset(businessId, true);
    if (input.videoUrl !== asset)
      throw new BadRequestException("Invalid Instagram publication approval");
    return this.publishInstagramMedia(user, businessId, input, {
      video_url: asset,
      media_type: "REELS",
    });
  }

  private async publishInstagramMedia(
    user: AuthenticatedUser,
    businessId: string,
    input: InstagramTarget,
    asset: InstagramMedia,
  ) {
    const reel = "video_url" in asset;
    const summary = input.summary.trim();
    if (
      input.approved !== true ||
      !META_ID.test(input.pageId) ||
      !META_ID.test(input.instagramId) ||
      !summary ||
      summary.length > 1500 ||
      hasAsciiControlCharacters(summary.replace(/[\n\t]/g, ""))
    )
      throw new BadRequestException("Invalid Instagram publication approval");

    const token = await this.token(user, businessId);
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
    const origin = new URL(reel ? asset.video_url : asset.image_url).origin;
    const link = input.campaignReference
      ? campaignLinks.campaignShareLink(origin, target, input.campaignReference)
      : createOrzellShareLink(origin, target);
    const caption = summary + "\n\n" + link;
    if (caption.length > 2200)
      throw new BadRequestException("Instagram caption is too long");

    const { pageId, instagramId } = input;
    const scope = { businessId, actorId: user.id };
    const fingerprint = JSON.stringify({
      pageId,
      instagramId,
      ...(reel ? { videoUrl: asset.video_url } : { imageUrl: asset.image_url }),
      caption,
    });
    const pageToken = await this.verifyInstagramTarget(
      token,
      pageId,
      instagramId,
    );
    const reservation = await this.idempotency.reserve(
      {
        ...scope,
        operation: reel
          ? "META_INSTAGRAM_REEL_CONTAINER_V1"
          : "META_INSTAGRAM_CONTAINER_V1",
      },
      input.idempotencyKey,
      fingerprint,
    );

    let creationId: unknown;
    if (reservation.statusCode === 202) {
      creationId = record(reservation.response).creationId;
    } else if (reservation.statusCode === null) {
      if (token !== (await this.token(user, businessId)))
        throw new ConflictException(
          "Meta connection changed; review publication again",
        );
      const media = record(
        await connectorJson(graph(`${instagramId}/media`), pageToken, {
          ...asset,
          caption,
        }),
      );
      creationId = media.id;
      if (typeof creationId !== "string" || !META_ID.test(creationId))
        throw unavailable();
      await this.idempotency.complete(reservation.id, 202, { creationId });
    }
    if (typeof creationId !== "string" || !META_ID.test(creationId))
      throw unavailable();

    // Processing can be checked again with the same approved draft, without creating another container.
    const container = graph(creationId);
    container.searchParams.set("fields", "id,status_code");
    const readiness = record(await connectorJson(container, pageToken));
    if (readiness.id !== creationId) throw unavailable();
    if (readiness.status_code === "IN_PROGRESS")
      return { businessId, pageId, instagramId, state: "PROCESSING" as const };
    if (
      readiness.status_code !== "FINISHED" &&
      readiness.status_code !== "PUBLISHED"
    )
      throw unavailable();

    const dispatch = await this.idempotency.reserve(
      {
        ...scope,
        operation: reel
          ? "META_INSTAGRAM_REEL_PUBLISH_V1"
          : "META_INSTAGRAM_PUBLISH_V1",
      },
      input.idempotencyKey,
      fingerprint,
    );
    if (dispatch.statusCode === 201 && dispatch.response)
      return dispatch.response;
    if (dispatch.statusCode !== null || readiness.status_code === "PUBLISHED")
      throw unavailable();
    if (token !== (await this.token(user, businessId)))
      throw new ConflictException(
        "Meta connection changed; review publication again",
      );
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: reel
        ? "INSTAGRAM_REEL_DISPATCH_APPROVED"
        : "INSTAGRAM_IMAGE_DISPATCH_APPROVED",
      resourceType: "InstagramPost",
      result: "SUCCEEDED",
    });
    const result = record(
      await connectorJson(graph(`${instagramId}/media_publish`), pageToken, {
        creation_id: creationId,
      }),
    );
    if (typeof result.id !== "string" || !META_ID.test(result.id))
      throw unavailable();
    const receipt = {
      businessId,
      pageId,
      instagramId,
      state: "PUBLISHED" as const,
      postId: result.id,
    };
    await this.idempotency.complete(dispatch.id, 201, receipt);
    return receipt;
  }

  async publish(
    user: AuthenticatedUser,
    businessId: string,
    input: MetaPublishInput,
  ) {
    const origin = process.env.ORZELL_PUBLIC_ORIGIN;
    if (process.env.ORZELL_META_PUBLISH_ENABLED !== "true" || !origin)
      throw unavailable();
    const summary = input.summary.trim();
    if (
      input.approved !== true ||
      !META_ID.test(input.pageId) ||
      !summary ||
      summary.length > 1500 ||
      hasAsciiControlCharacters(summary.replace(/[\n\t]/g, ""))
    )
      throw new BadRequestException("Invalid Facebook publication approval");

    const token = await this.token(user, businessId);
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
      ? campaignLinks.campaignShareLink(origin, target, input.campaignReference)
      : createOrzellShareLink(origin, target);
    const pageId = input.pageId;
    const url = graph(`${pageId}/feed`);
    const content = { message: summary, link, published: true };
    const reservation = await this.idempotency.reserve(
      { businessId, actorId: user.id, operation: "META_PAGE_POST_V1" },
      input.idempotencyKey,
      JSON.stringify({ pageId, content }),
    );
    if (reservation.statusCode === 201 && reservation.response)
      return reservation.response;
    if (reservation.statusCode !== null)
      throw new ConflictException("Invalid publication receipt");

    const pageToken = await this.pageToken(token, pageId);
    if (token !== (await this.token(user, businessId)))
      throw new ConflictException(
        "Meta connection changed; review publication again",
      );
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "META_PAGE_POST_DISPATCH_APPROVED",
      resourceType: "FacebookPagePost",
      result: "SUCCEEDED",
    });
    const result = record(await connectorJson(url, pageToken, content));
    if (
      typeof result.id !== "string" ||
      !result.id.startsWith(pageId + "_") ||
      !META_ID.test(result.id.slice(pageId.length + 1))
    )
      throw unavailable();
    const receipt = { businessId, pageId, postId: result.id };
    await this.idempotency.complete(reservation.id, 201, receipt);
    return receipt;
  }
}
