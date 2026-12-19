import { afterEach, expect, it, vi } from "vitest";
import {
  VISUAL_FINDING_SCHEMA,
  visualFindingFields,
} from "@beauty-platform/types";
import { MetricsService } from "../../infrastructure/metrics.service.js";
import {
  OpenAiBeautyProvider,
  validateAreaVisualPlan,
  validateVisualPlan,
} from "./openai-beauty.provider.js";

afterEach(() => vi.unstubAllEnvs());
const plan = {
  status: "PLAN",
  observations: ["Fotoğrafta görünür özellik."],
  questions: [],
  steps: ["Uzmanla görüş."],
  searchQuery: "bakım",
  limitations: ["Yerinde değerlendirme gerekir."],
};

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "validates %s structured output using one isolated request and unchanged budget",
  async (area) => {
    const key = area === "HAIR" ? "VISION" : area + "_VISION";
    const model = "synthetic-model";
    const fields = visualFindingFields(area);
    const findings = Object.fromEntries(
      Object.entries(fields).map(([name, field]) => [
        name,
        Object.keys(field.values)[0],
      ]),
    );
    const response = (input: unknown) =>
      new Response(
        JSON.stringify({
          status: "completed",
          model,
          output: [
            {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: JSON.stringify(input) }],
            },
          ],
          usage: { input_tokens: 20, output_tokens: 10, total_tokens: 30 },
        }),
      );
    for (const [k, v] of Object.entries({
      NODE_ENV: "test",
      MVP_AI_ENABLED: "true",
      OPENAI_API_KEY: "synthetic",
      ["OPENAI_" + key + "_MODEL"]: model,
      ["MVP_VISUAL_" + area + "_ENABLED"]: "true",
      ["MVP_VISUAL_" + area + "_FINDINGS_V2_FIXTURE"]: "true",
      ["MVP_AI_PUBLIC_" + key + "_COST_CONFIGURATION_ID"]: "fixture-rate",
      ["MVP_AI_" + key + "_MAX_INPUT_TOKENS"]: "8192",
    }))
      vi.stubEnv(k, v);
    const budget = {
      reserve: vi.fn(async () => ({ provider: "OPENAI", id: "hold" })),
      dispatch: vi.fn(async () => {}),
      settle: vi.fn(async () => {}),
      markUnknown: vi.fn(async () => {}),
    };
    const transport = vi
      .fn()
      .mockResolvedValueOnce(response({ ...plan, area, findings }));
    const provider = new OpenAiBeautyProvider(
      new MetricsService(),
      transport,
      budget as never,
    );
    const args = {
      area,
      jpeg: Buffer.from("synthetic"),
      intent: "care",
      target: "appearance",
      answers: [],
    };
    const result = await provider.analyzeForActor(args, { actorId: "owner" });
    expect(result.plan.findings).toEqual({
      schema: VISUAL_FINDING_SCHEMA,
      area,
      values: findings,
    });
    expect(transport).toHaveBeenCalledTimes(1);
    const body = JSON.parse(transport.mock.calls[0]![1].body);
    expect(body).toMatchObject({
      store: false,
      max_output_tokens: 2000,
      text: {
        format: {
          name: "salon_" + area.toLowerCase() + "_findings_v2",
          strict: true,
          schema: {
            properties: {
              area: { enum: [area] },
              findings: {
                additionalProperties: false,
                required: Object.keys(fields),
              },
            },
          },
        },
      },
    });
    expect(
      body.input[0].content.filter(
        (part: { type: string }) => part.type === "input_image",
      ),
    ).toHaveLength(1);
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 20n, 10n);
    const row = { ...plan, area, findings };
    expect(() => validateAreaVisualPlan(row, area, false)).toThrow();
    expect(() =>
      validateAreaVisualPlan({ ...plan, area }, area, true),
    ).toThrow();
    expect(() =>
      validateAreaVisualPlan(
        { ...row, findings: { ...findings, score: 100 } },
        area,
        true,
      ),
    ).toThrow();
    expect(() =>
      validateAreaVisualPlan({ ...row, observations: ["Nem %70"] }, area, true),
    ).toThrow();
    expect(() =>
      validateVisualPlan(result.plan, area === "HAIR" ? "NAIL" : "HAIR"),
    ).toThrow();
    vi.stubEnv("NODE_ENV", "production");
    expect(provider.canRequest("responses", area)).toBe(false);
    await expect(
      provider.analyzeForActor(args, { actorId: "owner" }),
    ).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
  },
);
it("refuses numerical appearance claims from the existing contract as well", () => {
  expect(() =>
    validateVisualPlan({ ...plan, observations: ["Benzerlik 90%"] }),
  ).toThrow("VISUAL_OUTPUT_INVALID");
  expect(validateVisualPlan(plan)).toEqual(plan);
});
