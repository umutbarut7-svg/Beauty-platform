/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Controller,
  Get,
  Header,
  Injectable,
  Param,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { ResourceIdPipe } from "../businesses/resource-id.pipe.js";
import { connectorRequestJson } from "../connector-operations/connector-http.js";

const unavailable = () =>
  new ServiceUnavailableException("TOKENX_TERMINAL_UNAVAILABLE");

function providerUrl(value: string) {
  const url = new URL(value);
  const host = url.hostname;
  if (
    url.protocol !== "https:" ||
    !/^(?:[a-z0-9-]+\.)+(?:devtokeninc|tokeninc)\.com$/.test(host) ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash
  )
    throw unavailable();
  return url;
}

function pilotConfig(businessId: string) {
  const {
    ORZELL_TOKENX_TERMINAL_READ_ENABLED: enabled,
    ORZELL_TOKENX_PILOT_BUSINESS_ID: tenant,
    ORZELL_TOKENX_PILOT_TERMINAL_ID: terminalId,
    ORZELL_TOKENX_AUTH_ORIGIN: authOrigin,
    ORZELL_TOKENX_TERMINAL_ENDPOINT: terminalEndpoint,
    ORZELL_TOKENX_CLIENT_ID: clientId,
    ORZELL_TOKENX_CLIENT_SECRET: clientSecret,
  } = process.env;
  if (enabled !== "true" || !tenant || tenant !== businessId) return null;
  if (
    !terminalId ||
    !/^(?:AV|AT)[A-Z0-9]{4,30}$/.test(terminalId) ||
    !authOrigin ||
    !terminalEndpoint ||
    !clientId ||
    !/^[A-Za-z0-9_.-]{1,128}$/.test(clientId) ||
    !clientSecret ||
    !/^[\x21-\x7e]{1,512}$/.test(clientSecret)
  )
    throw unavailable();
  try {
    const origin = providerUrl(authOrigin);
    const terminal = providerUrl(terminalEndpoint);
    if (origin.pathname !== "/" || terminal.pathname === "/")
      throw unavailable();
    return {
      auth: new URL("/v1/auth/token", origin),
      terminal,
      terminalId,
      credential: Buffer.from(`${clientId}:${clientSecret}`).toString("base64"),
    };
  } catch {
    throw unavailable();
  }
}

function record(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw unavailable();
  return value as Record<string, unknown>;
}

@Injectable()
export class TokenxTerminalService {
  constructor(private readonly permissions: PermissionsService) {}

  async check(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const pilot = pilotConfig(businessId);
    if (!pilot) return { businessId, status: "UNCONFIGURED" as const };
    const auth = record(
      await connectorRequestJson(pilot.auth, {
        method: "POST",
        headers: {
          authorization: `Basic ${pilot.credential}`,
          accept: "application/json",
        },
      }),
    );
    const token = record(auth.result);
    if (
      auth.status !== 201 ||
      token.tokenType !== "Bearer" ||
      typeof token.accessToken !== "string" ||
      !/^[A-Za-z0-9._~+\/=-]{1,4096}$/.test(token.accessToken)
    )
      throw unavailable();

    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const response = record(
      await connectorRequestJson(pilot.terminal, {
        method: "GET",
        headers: {
          "terminal-id": pilot.terminalId,
          access_token: token.accessToken,
          accept: "application/json",
        },
      }),
    );
    if (
      response.status !== 0 ||
      !Array.isArray(response.result) ||
      response.result.length !== 1
    )
      throw unavailable();
    const terminal = record(response.result[0]);
    if (
      terminal.id !== pilot.terminalId ||
      (terminal.mode !== 0 && terminal.mode !== 1)
    )
      throw unavailable();
    return {
      businessId,
      status: "TERMINAL_VERIFIED" as const,
      mode: terminal.mode === 0 ? ("LIST" as const) : ("IMMEDIATE" as const),
    };
  }
}

@Controller("businesses/:businessId/financial/tokenx-terminal")
@Throttle({ default: { limit: 5, ttl: 60_000 } })
export class TokenxTerminalController {
  constructor(private readonly service: TokenxTerminalService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  check(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.check(user, businessId);
  }
}
