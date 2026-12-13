/* eslint-disable @typescript-eslint/consistent-type-imports */
import { createHash, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  NotFoundException,
  Post,
  UnauthorizedException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Public } from "../auth/auth.decorators.js";
import {
  MonetizationService,
  type VerifiedPaymentWebhook,
} from "./monetization.service.js";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const terminalIdPattern = /^(?:AV|AT)[A-Z0-9]{4,30}$/;
const bearer = /^Bearer [A-Za-z0-9_-]{43,128}$/;
const operationTime = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new BadRequestException("INVALID_TOKENX_CALLBACK");
  return value as Record<string, unknown>;
}

function callbackType(operation: unknown, status: unknown) {
  if (operation === "BASKET_LOCKED") return "TOKENX_BASKET_LOCKED";
  if (operation === "BASKET_UNLOCKED") return "TOKENX_BASKET_UNLOCKED";
  if (operation === "BASKET_COMPLETED") {
    if (status === 0) return "TOKENX_BASKET_COMPLETED";
    if (status === -1) return "TOKENX_BASKET_ABANDONED";
    if (status === 99) return "TOKENX_BASKET_RECEIPT_VOID";
  }
  throw new BadRequestException("INVALID_TOKENX_CALLBACK");
}

export function verifyTokenxCallback(
  authorization: string | undefined,
  body: unknown,
): VerifiedPaymentWebhook {
  const {
    ORZELL_TOKENX_WEBHOOK_ENABLED: enabled,
    ORZELL_TOKENX_WEBHOOK_SECRET: callbackSecret,
    ORZELL_TOKENX_PILOT_BUSINESS_ID: tenantReference,
    ORZELL_TOKENX_PILOT_TERMINAL_ID: terminalId,
    ORZELL_TOKENX_CLIENT_ID: clientId,
  } = process.env;
  const expected = `Bearer ${callbackSecret ?? ""}`;
  if (
    enabled !== "true" ||
    !tenantReference ||
    !terminalId ||
    !terminalIdPattern.test(terminalId) ||
    !clientId ||
    !uuid.test(clientId) ||
    !bearer.test(expected)
  )
    throw new NotFoundException();

  if (
    typeof authorization !== "string" ||
    !bearer.test(authorization) ||
    !timingSafeEqual(digest(expected), digest(authorization))
  )
    throw new UnauthorizedException("INVALID_TOKENX_CALLBACK_AUTH");

  const event = record(body);
  if (event.clientId !== clientId || event.terminalId !== terminalId)
    throw new UnauthorizedException("INVALID_TOKENX_CALLBACK_AUTH");

  const data = record(event.data);
  const date = event.operationDate;
  if (
    typeof date !== "string" ||
    !operationTime.test(date) ||
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString() !== date ||
    typeof data.basketID !== "string" ||
    !uuid.test(data.basketID)
  )
    throw new BadRequestException("INVALID_TOKENX_CALLBACK");

  const type = callbackType(event.operation, data.status);
  const resourceReference = data.basketID.toLowerCase();
  const eventId = digest(
    JSON.stringify([
      tenantReference,
      clientId,
      terminalId,
      resourceReference,
      type,
      date,
    ]),
  ).toString("hex");
  return {
    eventId: `tokenx:${eventId}`,
    type,
    tenantReference,
    resourceReference,
  };
}

@Controller("payment-webhooks/tokenx")
@Throttle({ default: { limit: 120, ttl: 60_000 } })
export class TokenxWebhookController {
  constructor(private readonly monetization: MonetizationService) {}

  @Public()
  @HttpCode(204)
  @Post()
  async receive(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
  ) {
    const event = verifyTokenxCallback(authorization, body);
    await this.monetization.recordVerifiedPaymentWebhook(event);
  }
}
