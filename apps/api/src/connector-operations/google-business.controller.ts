/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  Equals,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import {
  GoogleBusinessOperations,
  GOOGLE_ID,
  GOOGLE_REVIEW_ID,
  type GooglePublishInput,
  type GoogleAppointmentLinkInput,
} from "./google-business.service.js";

class AccountsQuery {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(1024) pageToken?: string;
}

class LocationsQuery extends AccountsQuery {
  @IsString() @Matches(GOOGLE_ID) accountId!: string;
}

class ManagedLocationQuery extends LocationsQuery {
  @IsString() @Matches(GOOGLE_ID) locationId!: string;
}

class ReplyDraftBody {
  @IsString() @Matches(GOOGLE_ID) accountId!: string;
  @IsString() @Matches(GOOGLE_ID) locationId!: string;
  @IsString() @Matches(GOOGLE_REVIEW_ID) reviewId!: string;
}

class PublishBody implements GooglePublishInput {
  @IsString() @Matches(GOOGLE_ID) accountId!: string;
  @IsString() @Matches(GOOGLE_ID) locationId!: string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) serviceId!: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/)
  professionalId?: string;
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  campaignReference?: string;
  @IsString() @MinLength(1) @MaxLength(1500) summary!: string;
  @Equals(true) approved!: true;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
}

class AppointmentLinkBody implements GoogleAppointmentLinkInput {
  @IsString() @Matches(GOOGLE_ID) accountId!: string;
  @IsString() @Matches(GOOGLE_ID) locationId!: string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/) serviceId!: string;
  @Equals(true) approved!: true;
  @IsString() @Matches(/^[A-Za-z0-9._:-]{8,128}$/) idempotencyKey!: string;
}

@Controller("businesses/:businessId/connectors/google")
export class GoogleBusinessController {
  constructor(private readonly google: GoogleBusinessOperations) {}

  @Get("booking-eligibility")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  bookingEligibility(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ManagedLocationQuery,
  ) {
    return this.google.bookingEligibility(
      user,
      businessId,
      query.accountId,
      query.locationId,
    );
  }

  @Get("accounts")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  accounts(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: AccountsQuery,
  ) {
    return this.google.accounts(user, businessId, query.pageToken);
  }

  @Get("locations")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  locations(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: LocationsQuery,
  ) {
    return this.google.locations(
      user,
      businessId,
      query.accountId,
      query.pageToken,
    );
  }

  @Get("photos")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  photos(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ManagedLocationQuery,
  ) {
    return this.google.photos(
      user,
      businessId,
      query.accountId,
      query.locationId,
      query.pageToken,
    );
  }

  @Get("reviews")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 8, ttl: 60_000 } })
  reviews(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() query: ManagedLocationQuery,
  ) {
    return this.google.reviews(
      user,
      businessId,
      query.accountId,
      query.locationId,
      query.pageToken,
    );
  }

  @Post("reviews/reply-draft")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  replyDraft(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: ReplyDraftBody,
  ) {
    return this.google.reviewReplyDraft(
      user,
      businessId,
      body.accountId,
      body.locationId,
      body.reviewId,
    );
  }

  @Post("appointment-link")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  createAppointmentLink(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: AppointmentLinkBody,
  ) {
    return this.google.createAppointmentLink(user, businessId, body);
  }

  @Post("publish")
  @Header("Cache-Control", "no-store")
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() body: PublishBody,
  ) {
    return this.google.publish(user, businessId, body);
  }
}
