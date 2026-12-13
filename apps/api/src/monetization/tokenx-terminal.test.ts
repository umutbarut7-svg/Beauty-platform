import {
  ForbiddenException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PermissionsService } from "../auth/permissions.service.js";
import { TokenxTerminalService } from "./tokenx-terminal.js";

const user = {
  id: "manager",
  email: "synthetic@example.test",
  role: "BUSINESS_OWNER",
} as const;
const businessId = "pilot";
const terminalId = "AV0000000001";

function setup() {
  const environment = {
    ORZELL_TOKENX_TERMINAL_READ_ENABLED: "true",
    ORZELL_TOKENX_PILOT_BUSINESS_ID: businessId,
    ORZELL_TOKENX_PILOT_TERMINAL_ID: terminalId,
    ORZELL_TOKENX_AUTH_ORIGIN: "https://auth.devtokeninc.com",
    ORZELL_TOKENX_TERMINAL_ENDPOINT:
      "https://api.devtokeninc.com/synthetic-terminal",
    ORZELL_TOKENX_CLIENT_ID: "synthetic-client",
    ORZELL_TOKENX_CLIENT_SECRET: "synthetic-secret",
  };
  for (const [key, value] of Object.entries(environment))
    vi.stubEnv(key, value);
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  return {
    service: new TokenxTerminalService(
      permissions as unknown as PermissionsService,
    ),
    permissions,
    fetch,
  };
}

const token = () =>
  Response.json({
    status: 201,
    result: { accessToken: "synthetic-token", tokenType: "Bearer" },
  });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("TokenX read-only pilot terminal", () => {
  it("authenticates and reads the configured terminal without exposing provider credentials or identifiers", async () => {
    const { service, permissions, fetch } = setup();
    fetch.mockResolvedValueOnce(token()).mockResolvedValueOnce(
      Response.json({
        status: 0,
        result: [{ id: terminalId, mode: 1, branchId: "external-private" }],
      }),
    );
    expect(await service.check(user, businessId)).toEqual({
      businessId,
      status: "TERMINAL_VERIFIED",
      mode: "IMMEDIATE",
    });
    expect(permissions.assertBusinessAccess).toHaveBeenNthCalledWith(
      1,
      user,
      businessId,
      "financial:read",
    );
    expect(permissions.assertBusinessAccess).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      new URL("https://auth.devtokeninc.com/v1/auth/token"),
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: expect.objectContaining({
          authorization: expect.stringMatching(/^Basic /),
        }),
      }),
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      new URL("https://api.devtokeninc.com/synthetic-terminal"),
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        headers: expect.objectContaining({
          "terminal-id": terminalId,
          access_token: "synthetic-token",
        }),
      }),
    );
  });

  it("avoids provider calls for other tenants, disabled pilot and unauthorized users", async () => {
    const { service, permissions, fetch } = setup();
    await expect(service.check(user, "other")).resolves.toEqual({
      businessId: "other",
      status: "UNCONFIGURED",
    });
    vi.stubEnv("ORZELL_TOKENX_TERMINAL_READ_ENABLED", "false");
    await expect(service.check(user, businessId)).resolves.toEqual({
      businessId,
      status: "UNCONFIGURED",
    });
    vi.stubEnv("ORZELL_TOKENX_TERMINAL_READ_ENABLED", "true");
    permissions.assertBusinessAccess.mockRejectedValueOnce(
      new ForbiddenException(),
    );
    await expect(service.check(user, businessId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses foreign configured hosts, revoked authorization and unexpected terminal receipts", async () => {
    const { service, permissions, fetch } = setup();
    vi.stubEnv(
      "ORZELL_TOKENX_TERMINAL_ENDPOINT",
      "https://api.tokeninc.com.example.test/terminal",
    );
    await expect(service.check(user, businessId)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetch).not.toHaveBeenCalled();
    vi.stubEnv(
      "ORZELL_TOKENX_TERMINAL_ENDPOINT",
      "https://api.devtokeninc.com/synthetic-terminal",
    );
    permissions.assertBusinessAccess
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ForbiddenException());
    fetch.mockResolvedValueOnce(token());
    await expect(service.check(user, businessId)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
    fetch.mockResolvedValueOnce(token()).mockResolvedValueOnce(
      Response.json({
        status: 0,
        result: [{ id: "AT0000000002", mode: 1 }],
      }),
    );
    await expect(service.check(user, businessId)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});

describe("TokenX fiscal parameters preflight", () => {
  const endpoint = "https://api.devtokeninc.com/synthetic-fiscal";

  it("reads authorized fiscal sections and projects only section and VAT rate", async () => {
    const { service, permissions, fetch } = setup();
    vi.stubEnv("ORZELL_TOKENX_FISCAL_PARAMETERS_ENDPOINT", endpoint);
    fetch.mockResolvedValueOnce(token()).mockResolvedValueOnce(
      Response.json({
        status: 0,
        result: {
          terminal: terminalId,
          sections: [
            {
              sectionNo: 1,
              taxPercent: 1000,
              name: "Private section",
              plus: [{ name: "Private item" }],
            },
          ],
        },
      }),
    );

    await expect(service.fiscalParameters(user, businessId)).resolves.toEqual({
      businessId,
      status: "FISCAL_PARAMETERS_READ",
      sections: [{ sectionNo: 1, taxBasisPoints: 1000 }],
    });
    expect(permissions.assertBusinessAccess).toHaveBeenNthCalledWith(
      2,
      user,
      businessId,
      "financial:read",
    );
    expect(fetch).toHaveBeenNthCalledWith(
      2,
      new URL(endpoint),
      expect.objectContaining({
        method: "GET",
        redirect: "error",
        headers: expect.objectContaining({
          "terminal-id": terminalId,
          access_token: "synthetic-token",
        }),
      }),
    );
  });

  it("uses no upstream request without the endpoint or for another tenant", async () => {
    const { service, fetch } = setup();
    vi.stubEnv("ORZELL_TOKENX_FISCAL_PARAMETERS_ENDPOINT", undefined);
    await expect(service.fiscalParameters(user, businessId)).resolves.toEqual({
      businessId,
      status: "UNCONFIGURED",
    });
    vi.stubEnv("ORZELL_TOKENX_FISCAL_PARAMETERS_ENDPOINT", endpoint);
    await expect(service.fiscalParameters(user, "foreign")).resolves.toEqual({
      businessId: "foreign",
      status: "UNCONFIGURED",
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    {
      terminal: "AT0000000002",
      sections: [{ sectionNo: 1, taxPercent: 1000 }],
    },
    { terminal: terminalId, sections: [{ sectionNo: 1, taxPercent: "1000" }] },
    {
      terminal: terminalId,
      sections: [
        { sectionNo: 1, taxPercent: 1000 },
        { sectionNo: 1, taxPercent: 0 },
      ],
    },
  ])(
    "rejects a foreign terminal or malformed fiscal inventory",
    async (result) => {
      const { service, fetch } = setup();
      vi.stubEnv("ORZELL_TOKENX_FISCAL_PARAMETERS_ENDPOINT", endpoint);
      fetch
        .mockResolvedValueOnce(token())
        .mockResolvedValueOnce(Response.json({ status: 0, result }));
      await expect(
        service.fiscalParameters(user, businessId),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
    },
  );
});
