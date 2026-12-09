import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MetricsService } from "../../infrastructure/metrics.service.js";
import { OpenAiBeautyProvider } from "./openai-beauty.provider.js";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function fixture() {
  const env = {
    NODE_ENV: "production",
    MVP_AI_ENABLED: "true",
    OPENAI_API_KEY: "synthetic-unit-key",
    OPENAI_EMBEDDING_MODEL: "text-embedding-3-small",
    OPENAI_VISION_MODEL: "synthetic-unit-model",
    MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED: "true",
    MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID: "pilot",
    MVP_AI_TENANT_EMBEDDING_COST_CONFIGURATION_ID: "rate",
    MVP_AI_EMBEDDING_MAX_INPUT_TOKENS: "8192",
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  const vector = Array.from({ length: 1536 }, (_, i) => (i === 0 ? 1 : 0));
  const transport = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        model: "text-embedding-3-small",
        data: [{ embedding: vector }],
        usage: { prompt_tokens: 12, total_tokens: 12 },
      }),
    ),
  );
  vi.stubGlobal("fetch", transport);
  const budget = {
    reserve: vi.fn(async () => ({ provider: "OPENAI", id: "hold" })),
    dispatch: vi.fn(async () => {}),
    settle: vi.fn(async () => {}),
    markUnknown: vi.fn(async () => {}),
  };
  const provider = new OpenAiBeautyProvider(
    new MetricsService(),
    undefined,
    budget as never,
  );
  const actor = { actorId: "owner", businessId: "pilot" };
  return { provider, actor, budget, transport, vector };
}

describe("budgeted pilot embedding transport (mock fetch only)", () => {
  it("reserves the entire documented input limit before a single call", async () => {
    const { provider, actor, budget, transport, vector } = fixture();
    await expect(provider.embedForActor("saç", actor)).resolves.toMatchObject({
      vector,
    });
    expect(budget.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: "pilot",
        configurationId: "rate",
        maxInputTokens: 8192n,
        maxOutputTokens: 0n,
      }),
    );
    expect(budget.dispatch.mock.invocationCallOrder[0]!).toBeLessThan(
      transport.mock.invocationCallOrder[0]!,
    );
    expect(transport).toHaveBeenCalledTimes(1);
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 12n, 0n);
  });

  it("denies public, other tenant, direct unmetered and photo calls", async () => {
    const { provider, actor, budget, transport } = fixture();
    await expect(provider.embed("hair")).rejects.toThrow("AI_COST");
    await expect(
      provider.embedForActor("hair", { actorId: "public" }),
    ).rejects.toThrow();
    await expect(
      provider.embedForActor("hair", { ...actor, businessId: "other" }),
    ).rejects.toThrow("AI_COST");
    await expect(
      provider.analyzeForActor(
        {
          jpeg: Buffer.from("fixture"),
          intent: "hair",
          target: "care",
          answers: [],
        },
        actor,
      ),
    ).rejects.toThrow("AI_COST");
    expect(budget.reserve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it.each([
    ["MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED", "false"],
    ["MVP_AI_EMBEDDING_MAX_INPUT_TOKENS", "8191"],
    ["OPENAI_EMBEDDING_MODEL", "text-embedding-3-large"],
    ["MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID", ""],
    ["MVP_AI_TENANT_EMBEDDING_COST_CONFIGURATION_ID", ""],
  ])("fails closed for invalid %s", async (name, value) => {
    const { provider, actor, budget, transport } = fixture();
    vi.stubEnv(name, value);
    await expect(provider.embedForActor("hair", actor)).rejects.toThrow();
    expect(budget.reserve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
  });

  it("never calls the provider when durable admission rejects", async () => {
    const { provider, actor, budget, transport } = fixture();
    budget.reserve.mockRejectedValueOnce(new Error("denied"));
    await expect(provider.embedForActor("hair", actor)).rejects.toThrow(
      "denied",
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("retains uncertain spend on failure without retry", async () => {
    const { provider, actor, budget, transport } = fixture();
    transport.mockRejectedValueOnce(new Error("timeout"));
    await expect(provider.embedForActor("hair", actor)).rejects.toThrow(
      "AI_PROVIDER_UNAVAILABLE",
    );
    expect(transport).toHaveBeenCalledTimes(1);
    expect(budget.markUnknown).toHaveBeenCalledWith("OPENAI", "hold");
    expect(budget.settle).not.toHaveBeenCalled();
  });
});
