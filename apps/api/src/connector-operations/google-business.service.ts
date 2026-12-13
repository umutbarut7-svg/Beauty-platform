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

export const GOOGLE_ID = /^[0-9]{1,32}$/;
const providerUnavailable = () =>
  new ServiceUnavailableException(
    "Google Business Profile operation unavailable",
  );

export interface GooglePublishInput {
  accountId: string;
  locationId: string;
  serviceId: string;
  professionalId?: string;
  campaignReference?: string;
  summary: string;
  approved: boolean;
  idempotencyKey: string;
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw providerUnavailable();
  return value as Record<string, unknown>;
}

function providerPage(
  raw: unknown,
  list: string,
  prefix: string,
  label: string,
  limit: number,
) {
  const data = record(raw);
  const entries = data[list] === undefined ? [] : data[list];
  const nextPageToken = data.nextPageToken ?? null;
  if (
    !Array.isArray(entries) ||
    entries.length > limit ||
    (nextPageToken !== null &&
      (typeof nextPageToken !== "string" ||
        !nextPageToken.length ||
        nextPageToken.length > 1024 ||
        hasAsciiControlCharacters(nextPageToken)))
  )
    throw providerUnavailable();

  const seen = new Set<string>();
  const items = entries.map((rawEntry) => {
    const item = record(rawEntry);
    const rawName = item.name;
    const id =
      typeof rawName === "string" && rawName.startsWith(prefix)
        ? rawName.slice(prefix.length)
        : "";
    const name = item[label];
    if (
      !GOOGLE_ID.test(id) ||
      seen.has(id) ||
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 512 ||
      hasAsciiControlCharacters(name)
    )
      throw providerUnavailable();
    seen.add(id);
    return { id, name };
  });
  return { items, nextPageToken };
}

@Injectable()
export class GoogleBusinessOperations {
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
    if (process.env.ORZELL_GOOGLE_SYNC_ENABLED !== "true")
      throw providerUnavailable();
    return this.connectors.getAccessToken(user, businessId, "GOOGLE");
  }

  private async request(url: URL, token: string, body?: unknown) {
    try {
      const response = await fetch(url, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw providerUnavailable();
      const reader = response.body?.getReader();
      if (!reader) throw providerUnavailable();
      const decoder = new TextDecoder();
      let text = "";
      let size = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 256 * 1024) {
          await reader.cancel();
          throw providerUnavailable();
        }
        text += decoder.decode(value, { stream: true });
      }
      return JSON.parse(text + decoder.decode()) as unknown;
    } catch {
      throw providerUnavailable();
    }
  }

  async accounts(
    user: AuthenticatedUser,
    businessId: string,
    pageToken?: string,
  ) {
    const token = await this.token(user, businessId);
    const url = new URL(
      "https://mybusinessaccountmanagement.googleapis.com/v1/accounts",
    );
    url.searchParams.set("pageSize", "20");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const raw = await this.request(url, token);
    return {
      businessId,
      ...providerPage(raw, "accounts", "accounts/", "accountName", 20),
    };
  }

  private async locationPage(
    accountId: string,
    token: string,
    pageToken?: string,
  ) {
    if (!GOOGLE_ID.test(accountId))
      throw new BadRequestException("Invalid Google account");
    const url = new URL(
      `https://mybusinessbusinessinformation.googleapis.com/v1/accounts/${accountId}/locations`,
    );
    url.searchParams.set("pageSize", "50");
    url.searchParams.set("readMask", "name,title");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    return providerPage(
      await this.request(url, token),
      "locations",
      "locations/",
      "title",
      50,
    );
  }

  async locations(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    pageToken?: string,
  ) {
    const token = await this.token(user, businessId);
    return {
      businessId,
      accountId,
      ...(await this.locationPage(accountId, token, pageToken)),
    };
  }

  private async assertLocation(
    accountId: string,
    locationId: string,
    token: string,
  ) {
    let cursor: string | undefined;
    const seen = new Set<string>();
    for (let page = 0; page < 10; page++) {
      const { items, nextPageToken } = await this.locationPage(
        accountId,
        token,
        cursor,
      );
      if (items.some(({ id }) => id === locationId)) return;
      if (!nextPageToken || seen.has(nextPageToken)) break;
      seen.add(nextPageToken);
      cursor = nextPageToken;
    }
    throw new BadRequestException("Google location could not be verified");
  }

  async publish(
    user: AuthenticatedUser,
    businessId: string,
    input: GooglePublishInput,
  ) {
    const origin = process.env.ORZELL_PUBLIC_ORIGIN;
    if (process.env.ORZELL_GOOGLE_PUBLISH_ENABLED !== "true" || !origin)
      throw providerUnavailable();
    const summary = input.summary.trim();
    if (
      !input.approved ||
      !GOOGLE_ID.test(input.accountId) ||
      !GOOGLE_ID.test(input.locationId) ||
      !summary ||
      summary.length > 1500 ||
      hasAsciiControlCharacters(summary.replace(/[\n\t]/g, ""))
    )
      throw new BadRequestException("Invalid Google publication approval");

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
    const bookingUrl = input.campaignReference
      ? campaignLinks.campaignShareLink(origin, target, input.campaignReference)
      : createOrzellShareLink(origin, target);
    const { accountId, locationId } = input;
    const parent = `accounts/${accountId}/locations/${locationId}/localPosts`;
    const content = {
      summary,
      languageCode: "tr",
      topicType: "STANDARD",
      callToAction: { actionType: "BOOK", url: bookingUrl },
    };
    const reservation = await this.idempotency.reserve(
      { businessId, actorId: user.id, operation: "GOOGLE_LOCAL_POST_V1" },
      input.idempotencyKey,
      JSON.stringify({ parent, content }),
    );
    if (reservation.statusCode === 201 && reservation.response)
      return reservation.response;
    if (reservation.statusCode !== null)
      throw new ConflictException("Invalid publication receipt");

    await this.assertLocation(accountId, locationId, token);
    const currentToken = await this.token(user, businessId);
    if (token !== currentToken)
      throw new ConflictException(
        "Google connection changed; review publication again",
      );
    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "GOOGLE_LOCAL_POST_DISPATCH_APPROVED",
      resourceType: "GoogleLocalPost",
      result: "SUCCEEDED",
    });
    const res = record(
      await this.request(
        new URL(`https://mybusiness.googleapis.com/v4/${parent}`),
        currentToken,
        content,
      ),
    );
    const postId =
      typeof res.name === "string" && res.name.startsWith(parent + "/")
        ? res.name.slice(parent.length + 1)
        : "";
    if (
      !/^[A-Za-z0-9_-]{1,128}$/.test(postId) ||
      (res.state !== "LIVE" &&
        res.state !== "PROCESSING" &&
        res.state !== "REJECTED")
    )
      throw providerUnavailable();
    const receipt = {
      businessId,
      accountId,
      locationId,
      postId,
      state: res.state,
    };
    await this.idempotency.complete(reservation.id, 201, receipt);
    return receipt;
  }
}
