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
  sharedBookingEnabled,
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
export const GOOGLE_REVIEW_ID = /^[A-Za-z0-9_-]{1,200}$/;
const starRatings = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 } as const;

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

function verifiedReview(value: unknown, parent: string) {
  const review = record(value);
  const id = review.reviewId;
  const rating = review.starRating;
  const comment = review.comment ?? null;
  if (
    typeof id !== "string" ||
    !GOOGLE_REVIEW_ID.test(id) ||
    review.name !== parent + "/reviews/" + id ||
    typeof rating !== "string" ||
    !Object.hasOwn(starRatings, rating) ||
    !(
      comment === null ||
      (typeof comment === "string" &&
        comment.length <= 4096 &&
        !hasAsciiControlCharacters(comment.replace(/[\r\n\t]/g, "")))
    )
  )
    throw providerUnavailable();
  const reply = review.reviewReply;
  if (reply != null && typeof record(reply).comment !== "string")
    throw providerUnavailable();
  return {
    id,
    starRating: starRatings[rating as keyof typeof starRatings],
    comment,
    replied: reply != null,
  };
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

export interface GoogleAppointmentLinkInput {
  accountId: string;
  locationId: string;
  serviceId: string;
  approved: true;
  idempotencyKey: string;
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

  private async locationScope(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    locationId: string,
    flag:
      | "ORZELL_GOOGLE_REVIEW_SYNC_ENABLED"
      | "ORZELL_GOOGLE_MEDIA_SYNC_ENABLED"
      | "ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED",
  ) {
    if (process.env[flag] !== "true") throw providerUnavailable();
    if (!GOOGLE_ID.test(accountId) || !GOOGLE_ID.test(locationId))
      throw new BadRequestException("Invalid Google location");
    const token = await this.token(user, businessId);
    await this.assertLocation(accountId, locationId, token);
    return {
      token,
      parent: `accounts/${accountId}/locations/${locationId}`,
    };
  }

  async bookingEligibility(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    locationId: string,
  ) {
    const { token } = await this.locationScope(
      user,
      businessId,
      accountId,
      locationId,
      "ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED",
    );
    return this.locationBookingEligibility(
      token,
      businessId,
      accountId,
      locationId,
    );
  }

  private async locationBookingEligibility(
    token: string,
    businessId: string,
    accountId: string,
    locationId: string,
  ) {
    const url = new URL(
      "https://mybusinessplaceactions.googleapis.com/v1/placeActionTypeMetadata",
    );
    url.search = new URLSearchParams({
      filter: "location=locations/" + locationId,
      pageSize: "25",
    }).toString();
    const seen = new Set<string>();
    const types = new Set<string>();
    for (let page = 0; page < 4; page++) {
      const result = record(await this.request(url, token));
      const items = result.placeActionTypeMetadata ?? [];
      if (!Array.isArray(items) || items.length > 25)
        throw providerUnavailable();
      for (const item of items) {
        const type = record(item).placeActionType;
        if (typeof type !== "string" || !/^[A-Z_]{1,64}$/.test(type))
          throw providerUnavailable();
        types.add(type);
      }
      const cursor = result.nextPageToken;
      if (cursor === undefined || cursor === "") {
        return {
          businessId,
          accountId,
          locationId,
          appointment: types.has("APPOINTMENT"),
          onlineAppointment: types.has("ONLINE_APPOINTMENT"),
          ...(this.appointmentLinkPilotEnabled(businessId, locationId)
            ? { appointmentLinkPilotEnabled: true }
            : {}),
        };
      }
      if (
        typeof cursor !== "string" ||
        cursor.length > 1024 ||
        hasAsciiControlCharacters(cursor) ||
        seen.has(cursor)
      )
        throw providerUnavailable();
      seen.add(cursor);
      url.searchParams.set("pageToken", cursor);
    }
    throw providerUnavailable();
  }

  async photos(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    locationId: string,
    cursor?: string,
  ) {
    if (
      cursor !== undefined &&
      (!cursor || cursor.length > 1024 || hasAsciiControlCharacters(cursor))
    )
      throw new BadRequestException("Invalid Google media cursor");
    const { token, parent } = await this.locationScope(
      user,
      businessId,
      accountId,
      locationId,
      "ORZELL_GOOGLE_MEDIA_SYNC_ENABLED",
    );
    const url = new URL(`https://mybusiness.googleapis.com/v4/${parent}/media`);
    url.searchParams.set("pageSize", "25");
    if (cursor) url.searchParams.set("pageToken", cursor);
    const response = record(await this.request(url, token));
    const media = response.mediaItems ?? [];
    const nextPageToken = response.nextPageToken ?? null;
    if (
      !Array.isArray(media) ||
      media.length > 25 ||
      !(
        nextPageToken === null ||
        (typeof nextPageToken === "string" &&
          !!nextPageToken &&
          nextPageToken.length <= 1024 &&
          nextPageToken !== cursor &&
          !hasAsciiControlCharacters(nextPageToken))
      )
    )
      throw providerUnavailable();
    const items = [];
    const prefix = parent + "/media/";
    for (const value of media) {
      const item = record(value);
      if (typeof item.name !== "string" || !item.name.startsWith(prefix))
        throw providerUnavailable();
      const id = item.name.slice(prefix.length);
      if (!/^[A-Za-z0-9_=-]{1,512}$/.test(id)) throw providerUnavailable();
      if (item.mediaFormat !== "PHOTO" || item.attribution != null) continue;
      const category =
        item.locationAssociation == null
          ? null
          : (record(item.locationAssociation).category ?? null);
      if (!(
        category === null ||
        (typeof category === "string" && /^[A-Z_]{1,32}$/.test(category))
      ))
        throw providerUnavailable();
      items.push({ id, category });
    }
    if (new Set(items.map(({ id }) => id)).size !== items.length)
      throw providerUnavailable();
    return { businessId, accountId, locationId, items, nextPageToken };
  }

  async reviews(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    locationId: string,
    cursor?: string,
  ) {
    if (
      cursor !== undefined &&
      (!cursor || cursor.length > 1024 || hasAsciiControlCharacters(cursor))
    )
      throw new BadRequestException("Invalid Google review cursor");
    const { token, parent } = await this.locationScope(
      user,
      businessId,
      accountId,
      locationId,
      "ORZELL_GOOGLE_REVIEW_SYNC_ENABLED",
    );
    const url = new URL(
      `https://mybusiness.googleapis.com/v4/${parent}/reviews`,
    );
    url.searchParams.set("pageSize", "25");
    if (cursor) url.searchParams.set("pageToken", cursor);
    const response = record(await this.request(url, token));
    const reviews = response.reviews ?? [];
    const nextPageToken = response.nextPageToken ?? null;
    if (
      !Array.isArray(reviews) ||
      reviews.length > 25 ||
      !(
        nextPageToken === null ||
        (typeof nextPageToken === "string" &&
          !!nextPageToken &&
          nextPageToken.length <= 1024 &&
          nextPageToken !== cursor &&
          !hasAsciiControlCharacters(nextPageToken))
      )
    )
      throw providerUnavailable();
    const items = reviews.map((review) => verifiedReview(review, parent));
    if (new Set(items.map(({ id }) => id)).size !== items.length)
      throw providerUnavailable();
    return { businessId, accountId, locationId, items, nextPageToken };
  }

  async reviewReplyDraft(
    user: AuthenticatedUser,
    businessId: string,
    accountId: string,
    locationId: string,
    reviewId: string,
  ) {
    if (!GOOGLE_REVIEW_ID.test(reviewId))
      throw new BadRequestException("Invalid Google review");
    const { token, parent } = await this.locationScope(
      user,
      businessId,
      accountId,
      locationId,
      "ORZELL_GOOGLE_REVIEW_SYNC_ENABLED",
    );
    const url = new URL(
      `https://mybusiness.googleapis.com/v4/${parent}/reviews/${reviewId}`,
    );
    const review = verifiedReview(await this.request(url, token), parent);
    if (review.id !== reviewId) throw providerUnavailable();
    if (review.replied)
      throw new ConflictException("Google review already has a reply");
    const text =
      review.starRating >= 4
        ? "Değerlendirmeniz için teşekkür ederiz. Sizi yeniden ağırlamaktan memnuniyet duyarız."
        : review.starRating === 3
          ? "Geri bildiriminiz için teşekkür ederiz. Deneyiminiz hakkında eklemek istediklerinizi bizimle paylaşabilirsiniz."
          : "Geri bildiriminiz için teşekkür ederiz. Deneyiminizi daha iyi anlamak ve konuyu değerlendirmek için bizimle iletişime geçebilirsiniz.";
    return {
      businessId,
      accountId,
      locationId,
      reviewId,
      state: "LOCAL_DRAFT" as const,
      text,
    };
  }

  private appointmentLinkPilotEnabled(businessId: string, locationId: string) {
    return (
      process.env.ORZELL_GOOGLE_PLACE_ACTION_CREATE_ENABLED === "true" &&
      process.env.ORZELL_GOOGLE_PLACE_ACTION_PILOT_BUSINESS_ID === businessId &&
      process.env.ORZELL_GOOGLE_PLACE_ACTION_PILOT_LOCATION_ID === locationId &&
      Boolean(process.env.ORZELL_PUBLIC_ORIGIN)
    );
  }

  async createAppointmentLink(
    user: AuthenticatedUser,
    businessId: string,
    input: GoogleAppointmentLinkInput,
  ) {
    const { accountId, locationId, serviceId } = input;
    const origin = process.env.ORZELL_PUBLIC_ORIGIN;
    if (!this.appointmentLinkPilotEnabled(businessId, locationId) || !origin)
      throw providerUnavailable();
    if (
      input.approved !== true ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(serviceId)
    )
      throw new BadRequestException("Invalid Google appointment link approval");

    const { token } = await this.locationScope(
      user,
      businessId,
      accountId,
      locationId,
      "ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED",
    );
    const target = { businessId, serviceId };
    if (
      !sharedBookingEnabled(
        process.env.ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED,
        target,
      )
    )
      throw new BadRequestException("Shared booking target is unavailable");
    const offer = await this.published.resolve(target);
    if (!offer.professionals.length || !offer.locations.length)
      throw new BadRequestException("Shared booking target is unavailable");
    const eligibility = await this.locationBookingEligibility(
      token,
      businessId,
      accountId,
      locationId,
    );
    if (!eligibility.appointment)
      throw new BadRequestException(
        "Google location does not support appointment links",
      );

    const parent = `locations/${locationId}/placeActionLinks`;
    const content = {
      uri: createOrzellShareLink(origin, target),
      placeActionType: "APPOINTMENT",
    };
    const currentToken = await this.token(user, businessId);
    if (token !== currentToken)
      throw new ConflictException(
        "Google connection changed; review appointment link again",
      );
    const reservation = await this.idempotency.reserve(
      { businessId, actorId: user.id, operation: "GOOGLE_APPOINTMENT_LINK_V1" },
      input.idempotencyKey,
      JSON.stringify({ accountId, parent, content }),
    );
    if (reservation.statusCode === 201 && reservation.response)
      return reservation.response;
    if (reservation.statusCode !== null)
      throw new ConflictException("Invalid Google appointment link receipt");

    await this.audit.record({
      businessId,
      actorId: user.id,
      actorType: user.role,
      action: "GOOGLE_APPOINTMENT_LINK_DISPATCH_APPROVED",
      resourceType: "GooglePlaceActionLink",
      result: "SUCCEEDED",
    });
    const result = record(
      await this.request(
        new URL(`https://mybusinessplaceactions.googleapis.com/v1/${parent}`),
        currentToken,
        content,
      ),
    );
    const linkId =
      typeof result.name === "string" && result.name.startsWith(parent + "/")
        ? result.name.slice(parent.length + 1)
        : "";
    if (
      !/^[A-Za-z0-9_-]{1,200}$/.test(linkId) ||
      result.uri !== content.uri ||
      result.placeActionType !== content.placeActionType ||
      result.isDisabled === true
    )
      throw providerUnavailable();
    const receipt = {
      businessId,
      accountId,
      locationId,
      serviceId,
      linkId,
      state: "CREATED",
    };
    await this.idempotency.complete(reservation.id, 201, receipt);
    return receipt;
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
