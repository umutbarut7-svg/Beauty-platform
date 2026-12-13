/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { connectorJson } from "./connector-http.js";

export const YOUTUBE_CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,100}$/;
const PAGE_SIZE = 25;
const CONTROL = /[\p{Cc}]/u;

function unavailable() {
  return new ServiceUnavailableException("YouTube inventory unavailable");
}

function record(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw unavailable();
  return raw as Record<string, unknown>;
}

function title(raw: unknown) {
  if (
    typeof raw !== "string" ||
    !raw.trim() ||
    raw.length > 500 ||
    CONTROL.test(raw)
  )
    throw unavailable();
  return raw;
}

function page(raw: unknown, cursor?: string) {
  const value = record(raw);
  if (!Array.isArray(value.items) || value.items.length > PAGE_SIZE)
    throw unavailable();
  const nextPageToken = value.nextPageToken ?? null;
  if (
    nextPageToken !== null &&
    (typeof nextPageToken !== "string" ||
      !nextPageToken ||
      nextPageToken.length > 1024 ||
      CONTROL.test(nextPageToken) ||
      nextPageToken === cursor)
  )
    throw unavailable();
  return { items: value.items.map(record), nextPageToken };
}

function cursorParam(cursor?: string): Record<string, string> {
  if (
    cursor !== undefined &&
    (typeof cursor !== "string" ||
      !cursor ||
      cursor.length > 1024 ||
      CONTROL.test(cursor))
  )
    throw new BadRequestException("Invalid YouTube cursor");
  return cursor ? { pageToken: cursor } : {};
}

@Injectable()
export class YouTubeService {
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
    if (process.env.ORZELL_YOUTUBE_SYNC_ENABLED !== "true") throw unavailable();
    return this.connectors.getAccessToken(user, businessId, "YOUTUBE");
  }

  private async request(
    resource: "channels" | "playlistItems" | "videos",
    token: string,
    params: Record<string, string>,
  ) {
    const url = new URL("https://www.googleapis.com/youtube/v3/" + resource);
    url.search = new URLSearchParams(params).toString();
    return connectorJson(url, token);
  }

  private async channelPage(token: string, cursor?: string) {
    return page(
      await this.request("channels", token, {
        part: "snippet,contentDetails",
        mine: "true",
        maxResults: String(PAGE_SIZE),
        fields:
          "items(id,snippet/title,contentDetails/relatedPlaylists/uploads),nextPageToken",
        ...cursorParam(cursor),
      }),
      cursor,
    );
  }

  async channels(user: AuthenticatedUser, businessId: string, cursor?: string) {
    cursorParam(cursor);
    const token = await this.token(user, businessId);
    const result = await this.channelPage(token, cursor);
    const seen = new Set<string>();
    const items = result.items.map((item) => {
      if (
        typeof item.id !== "string" ||
        !YOUTUBE_CHANNEL_ID.test(item.id) ||
        seen.has(item.id)
      )
        throw unavailable();
      seen.add(item.id);
      return { id: item.id, title: title(record(item.snippet).title) };
    });
    return { businessId, items, nextPageToken: result.nextPageToken };
  }

  private async ownedUploads(token: string, channelId: string) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let attempt = 0; attempt < 5; attempt++) {
      const { items, nextPageToken } = await this.channelPage(token, cursor);
      const channel = items.find(({ id }) => id === channelId);
      if (channel) {
        const uploads = record(
          record(channel.contentDetails).relatedPlaylists,
        ).uploads;
        if (typeof uploads !== "string" || !PLAYLIST_ID.test(uploads))
          throw unavailable();
        return uploads;
      }
      if (!nextPageToken || seen.has(nextPageToken)) break;
      seen.add(nextPageToken);
      cursor = nextPageToken;
    }
    throw new NotFoundException("YouTube channel unavailable");
  }

  async videos(
    user: AuthenticatedUser,
    businessId: string,
    channelId: string,
    cursor?: string,
  ) {
    if (!YOUTUBE_CHANNEL_ID.test(channelId))
      throw new BadRequestException("Invalid YouTube channel");
    const cursorFields = cursorParam(cursor);
    const token = await this.token(user, businessId);
    const playlistId = await this.ownedUploads(token, channelId);
    const playlist = page(
      await this.request("playlistItems", token, {
        part: "contentDetails",
        playlistId,
        maxResults: String(PAGE_SIZE),
        fields: "items(contentDetails/videoId),nextPageToken",
        ...cursorFields,
      }),
      cursor,
    );
    const ids = new Set<string>();
    for (const item of playlist.items) {
      const { videoId } = record(item.contentDetails);
      if (typeof videoId !== "string" || !VIDEO_ID.test(videoId))
        throw unavailable();
      ids.add(videoId);
    }
    const byId = new Map<string, string>();
    if (ids.size) {
      const { items } = page(
        await this.request("videos", token, {
          part: "snippet,status",
          id: [...ids].join(","),
          fields: "items(id,snippet(channelId,title),status/privacyStatus)",
        }),
      );
      const seen = new Set<string>();
      for (const item of items) {
        const id = item.id;
        if (typeof id !== "string" || !ids.has(id) || seen.has(id))
          throw unavailable();
        seen.add(id);
        const snippet = record(item.snippet);
        if (
          snippet.channelId === channelId &&
          record(item.status).privacyStatus === "public"
        )
          byId.set(id, title(snippet.title));
      }
    }
    return {
      businessId,
      channelId,
      items: [...ids].flatMap((id) => {
        const videoTitle = byId.get(id);
        return videoTitle ? [{ id, title: videoTitle }] : [];
      }),
      nextPageToken: playlist.nextPageToken,
    };
  }
}
