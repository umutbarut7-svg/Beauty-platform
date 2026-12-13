import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConnectorsService } from "./connectors.service.js";
import {
  googleOAuthConfig,
  seal,
  stateDigest,
  unseal,
} from "./google-oauth.js";

const user = {
  id: "user-1",
  email: "owner@example.test",
  sessionId: "session-1",
  role: "BUSINESS_OWNER" as const,
};
const scope = "https://www.googleapis.com/auth/business.manage";

function fixture() {
  const tx = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    refreshSession: {
      findFirst: vi.fn().mockResolvedValue({ id: user.sessionId }),
    },
    connectorOAuthAttempt: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
    },
    providerConnection: {
      upsert: vi.fn(),
      findUnique: vi.fn(),
      delete: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
    },
    user: { findUnique: vi.fn().mockResolvedValue(user) },
  };
  const db = { ...tx, $transaction: vi.fn((fn) => fn(tx)) };
  const permissions = { assertBusinessAccess: vi.fn() };
  const audit = { record: vi.fn() };
  const service = new ConnectorsService(
    db as never,
    permissions as never,
    audit as never,
  );
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  return { tx, permissions, audit, service, request };
}

beforeEach(() => {
  vi.stubEnv("ORZELL_GOOGLE_OAUTH_ENABLED", "true");
  vi.stubEnv(
    "ORZELL_GOOGLE_OAUTH_CLIENT_ID",
    "test.apps.googleusercontent.com",
  );
  vi.stubEnv("ORZELL_GOOGLE_OAUTH_CLIENT_SECRET", "fixture-secret");
  vi.stubEnv(
    "ORZELL_GOOGLE_OAUTH_REDIRECT_URI",
    "https://api.example.test/connectors/oauth/google/callback",
  );
  vi.stubEnv(
    "ORZELL_CONNECTOR_KEYS",
    JSON.stringify({
      first: Buffer.alloc(32, 7).toString("base64url"),
      second: Buffer.alloc(32, 8).toString("base64url"),
    }),
  );
  vi.stubEnv("ORZELL_CONNECTOR_ACTIVE_KEY", "first");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Google connector authorization and credentials", () => {
  it("fails closed when configuration is disabled and prevents tenants denied by policy from starting OAuth", async () => {
    const { permissions, service, tx, request } = fixture();
    vi.stubEnv("ORZELL_GOOGLE_OAUTH_ENABLED", "false");
    expect((await service.list(user, "tenant-a")).connections).toEqual([
      {
        provider: "GOOGLE",
        status: "UNCONFIGURED",
        expiresAt: null,
        updatedAt: null,
      },
    ]);
    await expect(service.authorize(user, "tenant-a", "GOOGLE")).rejects.toThrow(
      "unavailable",
    );
    permissions.assertBusinessAccess.mockRejectedValue(
      new Error("Business access denied"),
    );
    await expect(service.authorize(user, "tenant-b", "GOOGLE")).rejects.toThrow(
      "Business access denied",
    );
    expect(tx.connectorOAuthAttempt.upsert).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("exchanges a one-time PKCE state into tenant-bound encrypted credentials", async () => {
    const { service, tx, request, audit } = fixture();
    const url = new URL(
      (await service.authorize(user, "tenant-a", "GOOGLE")).authorizationUrl,
    );
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.searchParams.get("scope")).toBe(scope);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const state = url.searchParams.get("state")!;
    const pending = tx.connectorOAuthAttempt.upsert.mock.calls[0]![0].create;
    const verifier = unseal(
      googleOAuthConfig()!,
      "tenant-a",
      "oauth:" + pending.stateHash,
      pending.verifier,
    );
    expect(stateDigest(verifier)).toBe(url.searchParams.get("code_challenge"));
    expect(pending.stateHash).toBe(stateDigest(state));
    expect(pending.verifier).not.toContain(verifier);
    tx.connectorOAuthAttempt.findUnique.mockResolvedValue(pending);
    tx.connectorOAuthAttempt.delete.mockImplementation(() =>
      tx.connectorOAuthAttempt.findUnique.mockResolvedValue(null),
    );
    request.mockResolvedValue(
      Response.json({
        token_type: "Bearer",
        access_token: "fixture-access",
        refresh_token: "fixture-refresh",
        expires_in: 3600,
        scope,
      }),
    );
    expect(await service.finish(state, "authorization-code")).toBe(true);
    expect(await service.finish(state, "authorization-code")).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0]![0]).toBe(
      "https://oauth2.googleapis.com/token",
    );
    const body = request.mock.calls[0]![1]?.body as URLSearchParams;
    expect(body.get("code_verifier")).toBe(verifier);
    const stored = tx.providerConnection.upsert.mock.calls[0]![0].create;
    expect(stored).toMatchObject({
      businessId: "tenant-a",
      provider: "GOOGLE",
    });
    expect(stored.access).not.toContain("fixture-access");
    expect(
      unseal(googleOAuthConfig()!, "tenant-a", "access", stored.access),
    ).toBe("fixture-access");
    expect(() =>
      unseal(googleOAuthConfig()!, "tenant-b", "access", stored.access),
    ).toThrow("unavailable");
    expect(
      JSON.stringify(audit.record.mock.calls.map(([entry]) => entry)),
    ).not.toContain("fixture-access");
  });

  it("does not exchange a callback if the initiating session has logged out", async () => {
    const { service, tx, request } = fixture();
    const url = new URL(
      (await service.authorize(user, "tenant-a", "GOOGLE")).authorizationUrl,
    );
    const pending = tx.connectorOAuthAttempt.upsert.mock.calls[0]![0].create;
    expect(pending.sessionId).toBe(user.sessionId);
    tx.connectorOAuthAttempt.findUnique.mockResolvedValue(pending);
    tx.refreshSession.findFirst.mockResolvedValue(null);
    expect(
      await service.finish(url.searchParams.get("state"), "authorization-code"),
    ).toBe(false);
    expect(tx.connectorOAuthAttempt.delete).toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(tx.providerConnection.upsert).not.toHaveBeenCalled();
  });

  it("refreshes with prior keys and persistently removes revoked grants", async () => {
    const { service, tx, request } = fixture();
    const config = googleOAuthConfig()!;
    tx.providerConnection.findUnique.mockResolvedValue({
      access: seal(config, "tenant-a", "access", "previous-access"),
      refresh: seal(config, "tenant-a", "refresh", "valid-refresh"),
      expiresAt: new Date(0),
    });
    vi.stubEnv("ORZELL_CONNECTOR_ACTIVE_KEY", "second");
    request.mockResolvedValueOnce(
      Response.json({
        token_type: "Bearer",
        access_token: "new-access",
        expires_in: 3600,
      }),
    );
    await expect(
      service.getAccessToken(user, "tenant-a", "GOOGLE"),
    ).resolves.toBe("new-access");
    const refreshed = tx.providerConnection.update.mock.calls[0]![0].data;
    expect(refreshed.refresh.startsWith("second.")).toBe(true);
    expect(
      unseal(googleOAuthConfig()!, "tenant-a", "refresh", refreshed.refresh),
    ).toBe("valid-refresh");
    request.mockResolvedValueOnce(
      Response.json({ error: "invalid_grant" }, { status: 400 }),
    );
    await expect(
      service.getAccessToken(user, "tenant-a", "GOOGLE"),
    ).rejects.toThrow("unavailable");
    expect(tx.providerConnection.delete).toHaveBeenCalledWith({
      where: {
        businessId_provider: { businessId: "tenant-a", provider: "GOOGLE" },
      },
    });
  });

  it("removes local tokens and invalidates pending authorization without a provider call", async () => {
    const { service, tx, request } = fixture();
    await expect(
      service.disconnect(user, "tenant-a", "GOOGLE"),
    ).resolves.toEqual({ disconnected: true });
    expect(tx.connectorOAuthAttempt.deleteMany).toHaveBeenCalledWith({
      where: { businessId: "tenant-a", provider: "GOOGLE" },
    });
    expect(tx.providerConnection.deleteMany).toHaveBeenCalledWith({
      where: { businessId: "tenant-a", provider: "GOOGLE" },
    });
    expect(request).not.toHaveBeenCalled();
  });
});
