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

function pilotConfig(businessId: string, kind: "terminal" | "fiscal") {
  const {
    ORZELL_TOKENX_TERMINAL_READ_ENABLED: enabled,
    ORZELL_TOKENX_PILOT_BUSINESS_ID: tenant,
    ORZELL_TOKENX_PILOT_TERMINAL_ID: terminalId,
    ORZELL_TOKENX_AUTH_ORIGIN: authOrigin,
    ORZELL_TOKENX_TERMINAL_ENDPOINT: terminalEndpoint,
    ORZELL_TOKENX_FISCAL_PARAMETERS_ENDPOINT: fiscalEndpoint,
    ORZELL_TOKENX_CLIENT_ID: clientId,
    ORZELL_TOKENX_CLIENT_SECRET: clientSecret,
  } = process.env;
  if (enabled !== "true" || !tenant || tenant !== businessId) return null;
  if (kind === "fiscal" && !fiscalEndpoint) return null;
  const endpoint = kind === "fiscal" ? fiscalEndpoint : terminalEndpoint;
  if (
    !terminalId ||
    !/^(?:AV|AT)[A-Z0-9]{4,30}$/.test(terminalId) ||
    !authOrigin ||
    !endpoint ||
    !clientId ||
    !/^[A-Za-z0-9_.-]{1,128}$/.test(clientId) ||
    !clientSecret ||
    !/^[\x21-\x7e]{1,512}$/.test(clientSecret)
  )
    throw unavailable();
  try {
    const origin = providerUrl(authOrigin);
    const resource = providerUrl(endpoint);
    if (origin.pathname !== "/" || resource.pathname === "/")
      throw unavailable();
    return {
      auth: new URL("/v1/auth/token", origin),
      resource,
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

  private async read(
    user: AuthenticatedUser,
    businessId: string,
    kind: "terminal" | "fiscal",
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const pilot = pilotConfig(businessId, kind);
    if (!pilot) return null;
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
      !/^[A-Za-z0-9._~+/=-]{1,4096}$/.test(token.accessToken)
    )
      throw unavailable();

    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "financial:read",
    );
    const response = record(
      await connectorRequestJson(pilot.resource, {
        method: "GET",
        headers: {
          "terminal-id": pilot.terminalId,
          access_token: token.accessToken,
          accept: "application/json",
        },
      }),
    );
    if (response.status !== 0) throw unavailable();
    return { terminalId: pilot.terminalId, result: response.result };
  }

  async check(user: AuthenticatedUser, businessId: string) {
    const response = await this.read(user, businessId, "terminal");
    if (!response) return { businessId, status: "UNCONFIGURED" as const };
    if (!Array.isArray(response.result) || response.result.length !== 1)
      throw unavailable();
    const terminal = record(response.result[0]);
    if (
      terminal.id !== response.terminalId ||
      (terminal.mode !== 0 && terminal.mode !== 1)
    )
      throw unavailable();
    return {
      businessId,
      status: "TERMINAL_VERIFIED" as const,
      mode: terminal.mode === 0 ? ("LIST" as const) : ("IMMEDIATE" as const),
    };
  }

  async fiscalParameters(user: AuthenticatedUser, businessId: string) {
    const response = await this.read(user, businessId, "fiscal");
    if (!response) return { businessId, status: "UNCONFIGURED" as const };

    const fiscal = record(response.result);
    if (
      fiscal.terminal !== response.terminalId ||
      !Array.isArray(fiscal.sections) ||
      fiscal.sections.length === 0 ||
      fiscal.sections.length > 100
    )
      throw unavailable();
    const sectionNumbers = new Set<number>();
    const sections = fiscal.sections.map((value) => {
      const { sectionNo, taxPercent } = record(value);
      if (
        typeof sectionNo !== "number" ||
        !Number.isSafeInteger(sectionNo) ||
        sectionNo < 1 ||
        sectionNumbers.has(sectionNo) ||
        typeof taxPercent !== "number" ||
        !Number.isInteger(taxPercent) ||
        taxPercent < 0 ||
        taxPercent > 10000
      )
        throw unavailable();
      sectionNumbers.add(sectionNo);
      return { sectionNo, taxBasisPoints: taxPercent };
    });
    return { businessId, status: "FISCAL_PARAMETERS_READ" as const, sections };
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

  @Get("fiscal-parameters")
  @Header("Cache-Control", "no-store")
  fiscalParameters(
    @CurrentUser() user: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.service.fiscalParameters(user, businessId);
  }
}
