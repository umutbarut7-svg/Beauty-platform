import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { verifyTokenxCallback } from "./tokenx-webhook.js";

const terminalId = "AV0000000001";
const clientId = "17df1981-d849-4a95-b9b0-bce139a4fd88";
const basketID = "06225faf-73b5-4cba-b9ad-cf32e5f109c6";
const secret = "a9".repeat(24);
const authorization = `Bearer ${secret}`;
const payload = {
  terminalId,
  clientId,
  operation: "BASKET_COMPLETED",
  operationDate: "2026-12-13T10:55:11.123Z",
  data: { basketID, status: 0, paymentItems: [{ amount: 1234 }] },
};

beforeEach(() => {
  vi.stubEnv("ORZELL_TOKENX_WEBHOOK_ENABLED", "true");
  vi.stubEnv("ORZELL_TOKENX_WEBHOOK_SECRET", secret);
  vi.stubEnv("ORZELL_TOKENX_PILOT_BUSINESS_ID", "pilot-business");
  vi.stubEnv("ORZELL_TOKENX_PILOT_TERMINAL_ID", terminalId);
  vi.stubEnv("ORZELL_TOKENX_CLIENT_ID", clientId);
});
afterEach(() => vi.unstubAllEnvs());

describe("TokenX pilot callback", () => {
  it("maps authorized status and gives replays a stable receipt key without card or payment details", () => {
    const first = verifyTokenxCallback(authorization, payload);
    expect(first).toEqual({
      eventId: expect.stringMatching(/^tokenx:[a-f0-9]{64}$/),
      tenantReference: "pilot-business",
      resourceReference: basketID,
      type: "TOKENX_BASKET_COMPLETED",
    });
    expect(
      verifyTokenxCallback(authorization, {
        ...payload,
        tenantReference: "foreign-business",
        data: { basketID, status: 0 },
      }),
    ).toEqual(first);
    const voidReceipt = verifyTokenxCallback(authorization, {
      ...payload,
      data: { basketID, status: 99 },
    });
    expect(voidReceipt.type).toBe("TOKENX_BASKET_RECEIPT_VOID");
    expect(voidReceipt.eventId).not.toBe(first.eventId);
  });

  it("fails closed when disabled or when bearer, client or terminal mismatches", () => {
    expect(() => verifyTokenxCallback(undefined, payload)).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      verifyTokenxCallback(authorization, { ...payload, clientId: basketID }),
    ).toThrow(UnauthorizedException);
    expect(() =>
      verifyTokenxCallback(authorization, {
        ...payload,
        terminalId: "AT0000000001",
      }),
    ).toThrow(UnauthorizedException);
    vi.stubEnv("ORZELL_TOKENX_WEBHOOK_ENABLED", "false");
    expect(() => verifyTokenxCallback(authorization, payload)).toThrow(
      NotFoundException,
    );
  });

  it("rejects unrecognized statuses and malformed operation timestamps", () => {
    expect(() =>
      verifyTokenxCallback(authorization, {
        ...payload,
        data: { basketID, status: "0" },
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      verifyTokenxCallback(authorization, {
        ...payload,
        operationDate: "2026-02-31T10:55:11.123Z",
      }),
    ).toThrow(BadRequestException);
  });
});
