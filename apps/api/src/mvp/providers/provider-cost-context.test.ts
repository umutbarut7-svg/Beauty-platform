import { afterEach, describe, it, expect, vi } from "vitest";
import { providerCostContext } from "./provider-cost-context.js";
afterEach(() => vi.unstubAllEnvs());
describe("trusted provider admission context", () => {
  it("requires operator-approved pricing and a token ceiling", () => {
    vi.stubEnv("MVP_AI_PUBLIC_EMBEDDING_COST_CONFIGURATION_ID", "");
    expect(() =>
      providerCostContext("embeddings", "text-embedding-3-small", {
        actorId: "u",
      }),
    ).toThrow();
    vi.stubEnv("MVP_AI_PUBLIC_EMBEDDING_COST_CONFIGURATION_ID", "rate");
    vi.stubEnv("MVP_AI_EMBEDDING_MAX_INPUT_TOKENS", "8193");
    expect(() =>
      providerCostContext("embeddings", "text-embedding-3-small", {
        actorId: "u",
      }),
    ).toThrow();
  });
  it("binds stable catalog job and actual tenant without public fallback", () => {
    vi.stubEnv("MVP_AI_TENANT_EMBEDDING_COST_CONFIGURATION_ID", "tenant-rate");
    vi.stubEnv("MVP_AI_EMBEDDING_MAX_INPUT_TOKENS", "8192");
    const actor = {
      actorId: "u",
      businessId: "b",
      event: { kind: "catalog" as const, id: "job" },
    };
    const first = providerCostContext(
      "embeddings",
      "text-embedding-3-small",
      actor,
    );
    expect(first).toMatchObject({
      actorId: "u",
      businessId: "b",
      configurationId: "tenant-rate",
      maxInputTokens: 8192n,
      maxOutputTokens: 0n,
    });
    expect(
      providerCostContext("embeddings", "text-embedding-3-small", actor)
        .eventId,
    ).toBe(first.eventId);
    expect(
      providerCostContext("embeddings", "text-embedding-3-small", {
        ...actor,
        businessId: "other",
      }).eventId,
    ).not.toBe(first.eventId);
  });
  it("does not invent a tenant for customer vision or allow a catalog event in vision", () => {
    vi.stubEnv("MVP_AI_PUBLIC_VISION_COST_CONFIGURATION_ID", "public-rate");
    vi.stubEnv("MVP_AI_VISION_MAX_INPUT_TOKENS", "10000");
    const actor = {
      actorId: "u",
      event: { kind: "visual" as const, id: "attempt" },
    };
    const context = providerCostContext("responses", "fixture", actor);
    expect(context).not.toHaveProperty("businessId");
    expect(context).toMatchObject({
      maxInputTokens: 10000n,
      maxOutputTokens: 2000n,
    });
    expect(() =>
      providerCostContext("responses", "fixture", {
        ...actor,
        event: { kind: "catalog", id: "job" },
      }),
    ).toThrow();
  });
});
