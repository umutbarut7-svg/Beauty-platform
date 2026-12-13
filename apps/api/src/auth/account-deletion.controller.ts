import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import {
  Equals,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
/* eslint-disable @typescript-eslint/consistent-type-imports */
import { AccountDeletionService } from "./account-deletion.service.js";
import { CurrentUser } from "./auth.decorators.js";
import type { AuthenticatedUser } from "./auth.types.js";

class RequestDeletionBody {
  @IsString() @MinLength(1) @MaxLength(256) password!: string;
  @Equals(true) confirm!: true;
}

class ConfirmDeletionBody {
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{7,79}$/)
  evidenceRef!: string;
  @Equals(true) retentionReviewed!: true;
}

@Controller("auth/account-deletion")
export class AccountDeletionController {
  constructor(private readonly deletion: AccountDeletionService) {}

  @Get()
  async current(@CurrentUser() user: AuthenticatedUser) {
    return { request: await this.deletion.current(user) };
  }

  @Post()
  @HttpCode(202)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  request(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: RequestDeletionBody,
  ) {
    return this.deletion.request(user, dto.password);
  }

  @Get("pending")
  pending(
    @CurrentUser() user: AuthenticatedUser,
    @Query("cursor") cursor?: string,
  ) {
    return this.deletion.pending(user, cursor);
  }

  @Post(":id/complete")
  @HttpCode(200)
  complete(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id") id: string,
    @Body() dto: ConfirmDeletionBody,
  ) {
    return this.deletion.complete(user, id, dto.evidenceRef);
  }
}
