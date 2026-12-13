/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { connectorJson } from "./connector-http.js";

const ORIGIN = "https://open.tiktokapis.com";
const CONTROL = /[\p{Cc}]/u;
const PAGE_SIZE = 20;

function unavailable() {
  return new ServiceUnavailableException("TikTok inventory unavailable");
}

function record(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw unavailable();
  return raw as Record<string, unknown>;
}

function providerData(raw: unknown) {
  const value = record(raw);
  if (record(value.error).code !== "ok") throw unavailable();
  return record(value.data);
}

function cursorValue(cursor?: string) {
  if (cursor === undefined) return undefined;
  if (typeof cursor !== "string" || !/^(0|[1-9][0-9]{0,15})$/.test(cursor))
    throw new BadRequestException("Invalid TikTok cursor");
  const result = Number(cursor);
  if (!Number.isSafeInteger(result))
    throw new BadRequestException("Invalid TikTok cursor");
  return result;
}

@Injectable()
export class TikTokService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
  ) {}

  private async token(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "growth:manage",
    );
    if (process.env.ORZELL_TIKTOK_SYNC_ENABLED !== "true") throw unavailable();
    return this.connectors.getAccessToken(user, businessId, "TIKTOK");
  }

  async profile(user: AuthenticatedUser, businessId: string) {
    const token = await this.token(user, businessId);
    const url = new URL("/v2/user/info/", ORIGIN);
    url.searchParams.set("fields", "display_name");
    const data = providerData(await connectorJson(url, token));
    const displayName = record(data.user).display_name;
    if (
      typeof displayName !== "string" ||
      !displayName.trim() ||
      displayName.length > 500 ||
      CONTROL.test(displayName)
    )
      throw unavailable();
    return { businessId, profile: { displayName } };
  }

  async videos(
    user: AuthenticatedUser,
    businessId: string,
    pageToken?: string,
  ) {
    const cursor = cursorValue(pageToken);
    const token = await this.token(user, businessId);
    const url = new URL("/v2/video/list/", ORIGIN);
    url.searchParams.set("fields", "id,title");
    // This provider POST is a read-only inventory operation.
    const data = providerData(
      await connectorJson(url, token, {
        max_count: PAGE_SIZE,
        ...(cursor === undefined ? {} : { cursor }),
      }),
    );
    const { videos, has_more: hasMore, cursor: nextCursor } = data;
    if (
      !Array.isArray(videos) ||
      videos.length > PAGE_SIZE ||
      typeof hasMore !== "boolean" ||
      (hasMore &&
        (typeof nextCursor !== "number" ||
          !Number.isSafeInteger(nextCursor) ||
          nextCursor < 0 ||
          (cursor !== undefined && nextCursor >= cursor)))
    )
      throw unavailable();
    const seen = new Set<string>();
    const items = videos.map((raw) => {
      const { id, title } = record(raw);
      if (typeof id !== "string" || !/^[0-9]{1,32}$/.test(id) || seen.has(id))
        throw unavailable();
      if (
        title !== undefined &&
        (typeof title !== "string" || title.length > 500 || CONTROL.test(title))
      )
        throw unavailable();
      seen.add(id);
      return {
        id,
        title:
          typeof title === "string" && title.trim() ? title : "TikTok videosu",
      };
    });
    return {
      businessId,
      items,
      nextPageToken: hasMore ? String(nextCursor) : null,
    };
  }
}
