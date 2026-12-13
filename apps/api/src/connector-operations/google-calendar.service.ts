/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash } from "node:crypto";
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { PermissionsService } from "../auth/permissions.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { connectorJson } from "./connector-http.js";

function unavailable() {
  return new ServiceUnavailableException(
    "Google Calendar inventory unavailable",
  );
}

function record(input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw unavailable();
  return input as Record<string, unknown>;
}

const pageSize = 25;
const control = /[\p{Cc}]/u;
function validCursor(input: unknown): input is string {
  return (
    typeof input === "string" &&
    !!input &&
    input.length <= 1024 &&
    !control.test(input)
  );
}

@Injectable()
export class GoogleCalendarService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly connectors: ConnectorsService,
  ) {}

  async calendars(
    user: AuthenticatedUser,
    businessId: string,
    cursor?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "settings:update",
    );
    if (process.env.ORZELL_GOOGLE_CALENDAR_SYNC_ENABLED !== "true")
      throw unavailable();
    if (cursor !== undefined && !validCursor(cursor))
      throw new BadRequestException("Invalid Google Calendar cursor");
    const token = await this.connectors.getAccessToken(
      user,
      businessId,
      "GOOGLE_CALENDAR",
    );
    const url = new URL(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList",
    );
    url.search = new URLSearchParams({
      maxResults: String(pageSize),
      fields: "items(id,summary,primary),nextPageToken",
      ...(cursor ? { pageToken: cursor } : {}),
    }).toString();
    const result = record(await connectorJson(url, token));
    const nextPageToken = result.nextPageToken ?? null;
    if (
      nextPageToken !== null &&
      (!validCursor(nextPageToken) || nextPageToken === cursor)
    )
      throw unavailable();
    const rows = result.items ?? [];
    if (!Array.isArray(rows) || rows.length > pageSize) throw unavailable();
    const seen = new Set<string>();
    const items = rows.map((raw) => {
      const row = record(raw);
      if (
        typeof row.id !== "string" ||
        !row.id ||
        row.id.length > 1024 ||
        control.test(row.id) ||
        seen.has(row.id) ||
        typeof row.summary !== "string" ||
        row.summary.length > 500 ||
        control.test(row.summary) ||
        (row.primary !== undefined && typeof row.primary !== "boolean")
      )
        throw unavailable();
      seen.add(row.id);
      // Calendar IDs often contain account email addresses. Keep them on the server.
      const id = createHash("sha256")
        .update(JSON.stringify([businessId, row.id]))
        .digest("hex");
      return {
        id,
        summary: row.summary.trim() || "Adsız takvim",
        primary: row.primary === true,
      };
    });
    return { businessId, items, nextPageToken };
  }
}
