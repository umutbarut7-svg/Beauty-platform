import { afterEach, expect, it, vi } from "vitest";
import { MetricsService } from "../../infrastructure/metrics.service.js";
import {
  OpenAiBeautyProvider,
  validateAreaVisualPlan,
  validateVisualPlan,
} from "./openai-beauty.provider.js";
import { photoPolicy } from "./provider-config.js";
import { providerCostContext } from "./provider-cost-context.js";
import sharp from "sharp";
import { requireConsultationPhotoQuality } from "./consultation-photo-quality.js";
import { PrivatePhotoStore } from "./private-photo-store.js";

afterEach(() => vi.unstubAllEnvs());
function set(values: Record<string, string>) {
  for (const [key, value] of Object.entries(values)) vi.stubEnv(key, value);
}
const plan = {
  status: "PLAN",
  observations: ["Sentetik test"],
  questions: [],
  steps: ["Uzmanla görüş"],
  searchQuery: "bakım",
  limitations: ["Yerinde değerlendirme"],
};

it.each(["SKIN", "NAIL"] as const)(
  "requires independent policy and model for %s; cost admission is area-specific in test transport only",
  async (area) => {
    set({
      NODE_ENV: "test",
      MVP_AI_ENABLED: "true",
      OPENAI_API_KEY: "synthetic",
      OPENAI_VISION_MODEL: "hair-model",
      MVP_PHOTO_POLICY_REVIEWED: "true",
      MVP_PHOTO_POLICY_VERSION: "hair-v1",
      MVP_PHOTO_NOTICE: "hair-notice",
      MVP_PHOTO_RETENTION_HOURS: "1",
      MVP_PHOTO_AUDIT_RETENTION_DAYS: "1",
      MVP_AI_PUBLIC_VISION_COST_CONFIGURATION_ID: "hair-rate",
      MVP_AI_VISION_MAX_INPUT_TOKENS: "1000",
    });
    const budget = {
      reserve: vi.fn(async () => ({ provider: "OPENAI", id: "hold" })),
      dispatch: vi.fn(async () => {}),
      settle: vi.fn(async () => {}),
      markUnknown: vi.fn(async () => {}),
    };
    const model = area.toLowerCase() + "-fixture";
    const transport = vi.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            status: "completed",
            model,
            output: [
              {
                type: "message",
                role: "assistant",
                status: "completed",
                content: [
                  {
                    type: "output_text",
                    text: JSON.stringify({ ...plan, area }),
                  },
                ],
              },
            ],
            usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
          }),
        ),
    );
    const provider = new OpenAiBeautyProvider(
      new MetricsService(),
      transport,
      budget as never,
    );
    const input = {
      area,
      jpeg: Buffer.from("synthetic"),
      intent: "bakım",
      target: "görünüm",
      answers: [],
    };
    expect(photoPolicy(area)).toBeNull();
    expect(provider.canRequest("responses", area)).toBe(false);
    await expect(
      provider.analyzeForActor(input, { actorId: "owner" }),
    ).rejects.toThrow();
    set({
      ["MVP_VISUAL_" + area + "_ENABLED"]: "true",
      ["OPENAI_" + area + "_VISION_MODEL"]: model,
      ["MVP_" + area + "_PHOTO_POLICY_REVIEWED"]: "true",
      ["MVP_" + area + "_PHOTO_POLICY_VERSION"]: "independent-v1",
      ["MVP_" + area + "_PHOTO_NOTICE"]: "area notice",
      ["MVP_" + area + "_PHOTO_RETENTION_HOURS"]: "2",
      ["MVP_" + area + "_PHOTO_AUDIT_RETENTION_DAYS"]: "1",
    });
    expect(photoPolicy(area)).toMatchObject({
      version: "independent-v1",
      retentionHours: 2,
    });
    await expect(
      provider.analyzeForActor(input, { actorId: "owner" }),
    ).rejects.toThrow("AI_COST_ADMISSION_REQUIRED");
    expect(transport).not.toHaveBeenCalled();
    set({
      ["MVP_AI_PUBLIC_" + area + "_VISION_COST_CONFIGURATION_ID"]:
        "independent-rate",
      ["MVP_AI_" + area + "_VISION_MAX_INPUT_TOKENS"]: "2000",
    });
    const result = await provider.analyzeForActor(input, { actorId: "owner" });
    expect(result).toMatchObject({ model, provider: "OPENAI", plan });
    expect(budget.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        configurationId: "independent-rate",
        model,
        maxInputTokens: 2000n,
      }),
    );
    const body = JSON.parse(transport.mock.calls[0]![1].body);
    expect(body).toMatchObject({
      model,
      store: false,
      max_output_tokens: 2000,
    });
    expect(body.instructions).toContain(
      area === "SKIN" ? "cosmetic skin" : "cosmetic appearance of nails",
    );
    expect(body.instructions).toContain("Do not diagnose");
    expect(body.text.format).toMatchObject({
      name: "salon_" + area.toLowerCase() + "_visual_plan_v1",
      strict: true,
      schema: {
        properties: { area: { type: "string", enum: [area] } },
        required: expect.arrayContaining(["area"]),
      },
    });
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 12n, 8n);
    // A completed, paid response with the right model but the wrong area
    // must be settled yet never become a customer report.
    transport.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "completed",
          model,
          output: [
            {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify({
                    ...plan,
                    area: area === "SKIN" ? "NAIL" : "SKIN",
                  }),
                },
              ],
            },
          ],
          usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
        }),
      ),
    );
    await expect(
      provider.analyzeForActor(input, { actorId: "owner" }),
    ).rejects.toThrow("VISUAL_AREA_UNVERIFIED");
    expect(budget.settle).toHaveBeenCalledTimes(2);
    set({ NODE_ENV: "production" });
    expect(provider.canRequest("responses", area)).toBe(false);
    await expect(
      provider.analyzeForActor(input, { actorId: "owner" }),
    ).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(2);
  },
);

it.each(["SKIN", "NAIL"] as const)(
  "rejects missing or cross-area provider attribution for %s",
  (area) => {
    const other = area === "SKIN" ? "NAIL" : "SKIN";
    expect(() => validateAreaVisualPlan(plan, area)).toThrow(
      "VISUAL_AREA_UNVERIFIED",
    );
    expect(() =>
      validateAreaVisualPlan({ ...plan, area: other }, area),
    ).toThrow("VISUAL_AREA_UNVERIFIED");
    expect(validateAreaVisualPlan({ ...plan, area }, area)).toEqual(plan);
    expect(() =>
      validateAreaVisualPlan({ ...plan, area, status: ["PLAN"] }, area),
    ).toThrow("VISUAL_OUTPUT_INVALID");
  },
);

it("cannot present recommendations while a provider needs a new photo or more information", () => {
  expect(() =>
    validateVisualPlan({
      ...plan,
      status: "NEEDS_INFORMATION",
      questions: ["Yeni fotoğraf?"],
    }),
  ).toThrow();
  expect(
    validateVisualPlan({
      ...plan,
      status: "NEEDS_INFORMATION",
      questions: ["Yeni fotoğraf?"],
      steps: [],
      searchQuery: "",
    }).status,
  ).toBe("NEEDS_INFORMATION");
});

it("rejects technically unsuitable images before storage or provider disclosure; does not score appearance", async () => {
  const fixture = await sharp({
    create: { width: 400, height: 400, channels: 3, background: "#fefefe" },
  })
    .jpeg()
    .toBuffer();
  const tiny = await sharp({
    create: { width: 50, height: 400, channels: 3, background: "#000" },
  })
    .jpeg()
    .toBuffer();
  const raw = Buffer.alloc(400 * 400 * 3);
  for (let i = 0; i < 400 * 400; i++)
    raw.fill(i % 400 < 200 ? 40 : 190, i * 3, i * 3 + 3);
  const good = await sharp(raw, {
    raw: { width: 400, height: 400, channels: 3 },
  })
    .jpeg()
    .toBuffer();
  const store = new PrivatePhotoStore();
  await expect(store.normalize(fixture, "image/jpeg", true)).rejects.toThrow(
    "PHOTO_QUALITY_INSUFFICIENT",
  );
  await expect(requireConsultationPhotoQuality(tiny)).rejects.toThrow(
    "PHOTO_QUALITY_INSUFFICIENT",
  );
  await expect(
    store.normalize(good, "image/jpeg", true),
  ).resolves.toBeInstanceOf(Buffer);
  await expect(requireConsultationPhotoQuality(good)).resolves.toBeUndefined();
});

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "rejects mismatched %s pricing and token reservations before any admission or dispatch",
  async (area) => {
    const key = area === "HAIR" ? "VISION" : area + "_VISION";
    const model = "shared-fixture-model";
    set({
      NODE_ENV: "test",
      MVP_AI_ENABLED: "true",
      OPENAI_API_KEY: "synthetic",
      OPENAI_VISION_MODEL: model,
      OPENAI_SKIN_VISION_MODEL: model,
      OPENAI_NAIL_VISION_MODEL: model,
      MVP_VISUAL_SKIN_ENABLED: "true",
      MVP_VISUAL_NAIL_ENABLED: "true",
      MVP_AI_PUBLIC_VISION_COST_CONFIGURATION_ID: "hair-rate",
      MVP_AI_PUBLIC_SKIN_VISION_COST_CONFIGURATION_ID: "skin-rate",
      MVP_AI_PUBLIC_NAIL_VISION_COST_CONFIGURATION_ID: "nail-rate",
      MVP_AI_VISION_MAX_INPUT_TOKENS: "1000",
      MVP_AI_SKIN_VISION_MAX_INPUT_TOKENS: "2000",
      MVP_AI_NAIL_VISION_MAX_INPUT_TOKENS: "3000",
    });
    const budget = {
      reserve: vi.fn(async () => ({ provider: "OPENAI", id: "hold" })),
      dispatch: vi.fn(async () => {}),
      settle: vi.fn(async () => {}),
      markUnknown: vi.fn(async () => {}),
    };
    const transport = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: "completed",
          model,
          output: [
            {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [
                {
                  type: "output_text",
                  text: JSON.stringify(
                    area === "HAIR" ? plan : { ...plan, area },
                  ),
                },
              ],
            },
          ],
          usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
        }),
      ),
    );
    const provider = new OpenAiBeautyProvider(
      new MetricsService(),
      transport,
      budget as never,
    );
    const input = {
      area,
      jpeg: Buffer.from("synthetic"),
      intent: "care",
      target: "appearance",
      answers: [],
    };
    const context = providerCostContext(
      "responses",
      model,
      { actorId: "owner" },
      area,
    );
    const other = providerCostContext(
      "responses",
      model,
      { actorId: "owner" },
      area === "HAIR" ? "SKIN" : "HAIR",
    );
    for (const forged of [
      { ...context, configurationId: other.configurationId },
      { ...context, maxInputTokens: context.maxInputTokens - 1n },
      { ...context, maxOutputTokens: context.maxOutputTokens - 1n },
      { ...context, maxOutputTokens: context.maxOutputTokens + 1n },
    ]) {
      await expect(provider.analyze(input, forged)).rejects.toThrow(
        "AI_COST_ADMISSION_REQUIRED",
      );
    }
    // Pricing or limits may also be changed between context construction and dispatch.
    set({ ["MVP_AI_" + key + "_MAX_INPUT_TOKENS"]: "4000" });
    await expect(provider.analyze(input, context)).rejects.toThrow(
      "AI_COST_ADMISSION_REQUIRED",
    );
    expect(budget.reserve).not.toHaveBeenCalled();
    expect(budget.dispatch).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
    const refreshed = providerCostContext(
      "responses",
      model,
      { actorId: "owner" },
      area,
    );
    await expect(provider.analyze(input, refreshed)).resolves.toMatchObject({
      model,
      plan,
    });
    expect(budget.reserve).toHaveBeenCalledWith(refreshed);
    expect(JSON.parse(transport.mock.calls[0]![1].body).max_output_tokens).toBe(
      Number(refreshed.maxOutputTokens),
    );
    expect(transport).toHaveBeenCalledTimes(1);
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 12n, 8n);
  },
);
