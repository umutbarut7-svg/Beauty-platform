import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SEMANTIC_PILOT_TERMS } from "@beauty-platform/types";
import { SemanticService } from "./semantic.service.js";

afterEach(() => vi.unstubAllEnvs());

const user = {
  id: "owner",
  email: "synthetic@example.test",
  role: "BUSINESS_OWNER" as const,
};

function fixture() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  vi.stubEnv("MVP_SEMANTIC_ENABLED", "true");
  vi.stubEnv("MVP_AI_ENABLED", "true");
  vi.stubEnv("OPENAI_API_KEY", "synthetic-not-a-key");
  vi.stubEnv("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small");
  vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED", "true");
  vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID", "pilot");
  const permissions = {
    assertBusinessAccess: vi.fn(async () => {}),
  };
  const ai = { canRequest: vi.fn(() => true), embedForActor: vi.fn() };
  const guard = { assertEnabled: vi.fn(async () => {}) };
  const service = new SemanticService(
    {} as never,
    permissions as never,
    ai as never,
    guard as never,
    {} as never,
    {} as never,
  );
  return { service, permissions, ai, guard };
}

describe("read-only semantic pilot configuration", () => {
  it("shows only the controlled terms for the configured business", async () => {
    const { service, permissions, ai } = fixture();
    await expect(service.pilotCapability(user, "pilot")).resolves.toEqual({
      configured: true,
      terms: [...SEMANTIC_PILOT_TERMS],
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "pilot",
      "service:update",
    );
    await expect(service.pilotCapability(user, "other")).resolves.toEqual({
      configured: false,
      terms: [],
    });
    expect(ai.embedForActor).not.toHaveBeenCalled();
  });

  it("does not disclose configuration or call the provider to unauthorized users", async () => {
    const { service, permissions, ai } = fixture();
    permissions.assertBusinessAccess.mockRejectedValueOnce(new Error("denied"));
    await expect(service.pilotCapability(user, "pilot")).rejects.toThrow(
      "denied",
    );
    expect(ai.canRequest).not.toHaveBeenCalled();
    expect(ai.embedForActor).not.toHaveBeenCalled();
  });

  it("does not show paid actions when the tenant stop is active", async () => {
    const { service, guard, ai } = fixture();
    guard.assertEnabled.mockRejectedValueOnce(new Error("disabled"));
    await expect(service.pilotCapability(user, "pilot")).resolves.toEqual({
      configured: false,
      terms: [],
    });
    expect(guard.assertEnabled).toHaveBeenCalledWith("MVP_SEMANTIC", "pilot");
    expect(ai.embedForActor).not.toHaveBeenCalled();
  });

  it("fails closed while disabled or outside production mode", async () => {
    const { service, ai } = fixture();
    ai.canRequest.mockReturnValue(false);
    await expect(service.pilotCapability(user, "pilot")).resolves.toEqual({
      configured: false,
      terms: [],
    });
    ai.canRequest.mockReturnValue(true);
    vi.stubEnv("NODE_ENV", "test");
    await expect(service.pilotCapability(user, "pilot")).resolves.toEqual({
      configured: false,
      terms: [],
    });
    expect(ai.embedForActor).not.toHaveBeenCalled();
  });
});
