/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { hasAsciiControlCharacters } from "@beauty-platform/types";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ConnectorsService } from "../connectors/connectors.service.js";
import { connectorJson } from "./connector-http.js";

export const AD_ACCOUNT_ID = /^[0-9]{1,32}$/;
const currencyCode = /^[A-Z]{3}$/;
const count = /^(?:0|[1-9][0-9]{0,19})$/;
const amount = /^(?:0|[1-9][0-9]{0,19})(?:\.[0-9]{1,6})?$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const unavailable = () =>
  new ServiceUnavailableException("Meta Ads operation unavailable");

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

function dateField(value: unknown): value is string {
  if (typeof value !== "string" || !date.test(value)) return false;
  const parsed = new Date(value);
  return (
    Number.isFinite(parsed.valueOf()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

@Injectable()
export class MetaAdsService {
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
    if (process.env.ORZELL_META_ADS_SYNC_ENABLED !== "true")
      throw unavailable();
    return this.connectors.getAccessToken(user, businessId, "META");
  }

  private async list(token: string, cursor?: string) {
    if (cursor && (cursor.length > 512 || hasAsciiControlCharacters(cursor)))
      throw new BadRequestException("Invalid Meta Ads cursor");
    const url = graph("me/adaccounts");
    url.search = new URLSearchParams({
      fields: "id,account_id,name,currency",
      limit: "25",
      ...(cursor ? { after: cursor } : {}),
    }).toString();
    const data = record(await connectorJson(url, token));
    if (!Array.isArray(data.data) || data.data.length > 25) throw unavailable();
    const seen = new Set<string>();
    const items = data.data.map((raw) => {
      const item = record(raw);
      const { account_id: id, name, currency } = item;
      if (
        typeof id !== "string" ||
        !AD_ACCOUNT_ID.test(id) ||
        item.id !== "act_" + id ||
        seen.has(id) ||
        typeof name !== "string" ||
        !name.trim() ||
        name.length > 500 ||
        hasAsciiControlCharacters(name) ||
        typeof currency !== "string" ||
        !currencyCode.test(currency)
      )
        throw unavailable();
      seen.add(id);
      return { id, name, currency };
    });
    const page = data.paging === undefined ? null : record(data.paging);
    const nextCursor = page?.next ? record(page.cursors).after : null;
    if (
      nextCursor !== null &&
      (typeof nextCursor !== "string" ||
        !nextCursor ||
        nextCursor === cursor ||
        nextCursor.length > 512 ||
        hasAsciiControlCharacters(nextCursor))
    )
      throw unavailable();
    return { items, nextCursor };
  }

  async accounts(user: AuthenticatedUser, businessId: string, cursor?: string) {
    return {
      businessId,
      ...(await this.list(await this.token(user, businessId), cursor)),
    };
  }

  private async verifiedAccount(token: string, accountId: string) {
    let cursor: string | undefined;
    const visited = new Set<string>();
    for (let page = 0; page < 10; page++) {
      const { items, nextCursor } = await this.list(token, cursor);
      const account = items.find(({ id }) => id === accountId);
      if (account) return account;
      if (!nextCursor || visited.has(nextCursor)) break;
      visited.add(nextCursor);
      cursor = nextCursor;
    }
    throw new BadRequestException("Meta ad account could not be verified");
  }

  async insights(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
  ) {
    if (!AD_ACCOUNT_ID.test(accountId))
      throw new BadRequestException("Invalid Meta ad account");
    const token = await this.token(user, businessId);
    const account = await this.verifiedAccount(token, accountId);
    const url = graph(`act_${accountId}/insights`);
    url.search = new URLSearchParams({
      level: "account",
      date_preset: "last_7d",
      fields:
        "account_id,account_currency,spend,impressions,clicks,date_start,date_stop",
      limit: "2",
    }).toString();
    const data = record(await connectorJson(url, token));
    if (
      !Array.isArray(data.data) ||
      data.data.length > 1 ||
      (data.paging != null && record(data.paging).next)
    )
      throw unavailable();
    const scope = { businessId, accountId, window: "LAST_7_DAYS" as const };
    if (!data.data.length) return { ...scope, metrics: null };
    const row = record(data.data[0]);
    const {
      account_currency: currency,
      spend,
      impressions,
      clicks,
      date_start: startDate,
      date_stop: endDate,
    } = row;
    if (
      row.account_id !== accountId ||
      currency !== account.currency ||
      typeof spend !== "string" ||
      !amount.test(spend) ||
      typeof impressions !== "string" ||
      !count.test(impressions) ||
      typeof clicks !== "string" ||
      !count.test(clicks) ||
      !dateField(startDate) ||
      !dateField(endDate) ||
      endDate < startDate ||
      Date.parse(endDate) - Date.parse(startDate) > 6 * 86_400_000
    )
      throw unavailable();
    return {
      ...scope,
      metrics: { currency, spend, impressions, clicks, startDate, endDate },
    };
  }
}
