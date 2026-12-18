import { afterEach, expect, it, vi } from "vitest";
import sharp from "sharp";
import { visualFindingFields } from "@beauty-platform/types";
import { MetricsService } from "../../infrastructure/metrics.service.js";
import { OpenAiBeautyProvider } from "./openai-beauty.provider.js";
import {
  desiredLookCostContext,
  providerCostContext,
} from "./provider-cost-context.js";
afterEach(() => vi.unstubAllEnvs());

async function imageFixture(offset: number) {
  const raw = Buffer.alloc(400 * 400 * 3);
  for (let i = 0; i < 400 * 400; i++) {
    const pattern = (Math.floor(i / 400 / 20) + Math.floor((i % 400) / 20)) % 2;
    raw.fill(pattern ? 190 + offset : 40 + offset, i * 3, i * 3 + 3);
  }
  return sharp(raw, { raw: { width: 400, height: 400, channels: 3 } })
    .jpeg()
    .toBuffer();
}
it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "isolated %s comparison uses two separately identified images, an independent hold and no live dispatch",
  async (area) => {
    const key = area === "HAIR" ? "VISION" : area + "_VISION";
    const model = "compare-fixture",
      singleModel = "single-fixture";
    const targetKey = area + "_TARGET_COMPARISON";
    for (const [k, v] of Object.entries({
      NODE_ENV: "test",
      MVP_AI_ENABLED: "true",
      OPENAI_API_KEY: "synthetic",
      ["OPENAI_" + key + "_MODEL"]: singleModel,
      ["MVP_VISUAL_" + area + "_ENABLED"]: "true",
      ["MVP_AI_PUBLIC_" + key + "_COST_CONFIGURATION_ID"]:
        "single-fixture-rate",
      ["MVP_AI_" + key + "_MAX_INPUT_TOKENS"]: "8192",
      ["OPENAI_" + targetKey + "_MODEL"]: model,
      ["MVP_VISUAL_" + area + "_TARGET_COMPARISON_FIXTURE"]: "true",
      ["MVP_AI_PUBLIC_" + targetKey + "_COST_CONFIGURATION_ID"]:
        "target-fixture-rate",
      ["MVP_AI_" + targetKey + "_MAX_INPUT_TOKENS"]: "8192",
    }))
      vi.stubEnv(k, v);
    const fields = visualFindingFields(area);
    const current = Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [
        key,
        Object.keys(field.values)[0],
      ]),
    );
    const target = Object.fromEntries(
      Object.entries(fields).map(([key, field]) => [
        key,
        Object.keys(field.values)[1],
      ]),
    );
    const reply = (content: unknown) =>
      new Response(
        JSON.stringify({
          status: "completed",
          model,
          output: [
            {
              type: "message",
              role: "assistant",
              status: "completed",
              content: [{ type: "output_text", text: JSON.stringify(content) }],
            },
          ],
          usage: { input_tokens: 100, output_tokens: 30, total_tokens: 130 },
        }),
      );
    const budget = {
      reserve: vi.fn(async () => ({ provider: "OPENAI", id: "hold" })),
      dispatch: vi.fn(async () => {}),
      settle: vi.fn(async () => {}),
      markUnknown: vi.fn(async () => {}),
    };
    const transport = vi
      .fn()
      .mockResolvedValueOnce(reply({ area, current, target }))
      .mockResolvedValueOnce(reply({ area, current, target, similarity: 90 }));
    const provider = new OpenAiBeautyProvider(
      new MetricsService(),
      transport,
      budget as never,
    );
    const actor = {
      actorId: "owner",
      event: { kind: "visual" as const, id: "pair-fixture" },
    };
    const currentJpeg = await imageFixture(0),
      targetJpeg = await imageFixture(10);
    const input = { area, currentJpeg, targetJpeg };
    const context = desiredLookCostContext(model, actor, area);
    expect(context.eventId).not.toBe(
      providerCostContext("responses", singleModel, actor, area).eventId,
    );
    expect(context.configurationId).toBe("target-fixture-rate");
    // Without separate configuration, fail before reservation or transport.
    vi.stubEnv(
      "MVP_AI_PUBLIC_" + targetKey + "_COST_CONFIGURATION_ID",
      "single-fixture-rate",
    );
    await expect(
      provider.compareDesiredLookForActor(input, actor),
    ).rejects.toThrow("AI_COST_ADMISSION_REQUIRED");
    vi.stubEnv(
      "MVP_AI_PUBLIC_" + targetKey + "_COST_CONFIGURATION_ID",
      "target-fixture-rate",
    );
    await expect(
      provider.compareDesiredLookForActor(
        { ...input, targetJpeg: currentJpeg },
        actor,
      ),
    ).rejects.toThrow("DESIRED_LOOK_DISTINCT_IMAGES_REQUIRED");
    await expect(
      provider.compareDesiredLookForActor(
        { ...input, targetJpeg: Buffer.from("invalid") },
        actor,
      ),
    ).rejects.toThrow("PHOTO_QUALITY_INSUFFICIENT");
    expect(budget.reserve).not.toHaveBeenCalled();
    expect(transport).not.toHaveBeenCalled();
    const recheck = vi.fn(async () => {});
    const result = await provider.compareDesiredLookForActor(
      input,
      actor,
      recheck,
    );
    expect(recheck).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      provider: "OPENAI",
      model,
      comparison: { area, status: "CONSULTATION" },
    });
    expect(
      result.comparison.items.some(
        (row) => row.difference === "DIFFERENT_VISIBLE_CATEGORY",
      ),
    ).toBe(true);
    expect(budget.reserve).toHaveBeenCalledWith(context);
    expect(budget.dispatch).toHaveBeenCalledWith("OPENAI", "hold");
    expect(budget.settle).toHaveBeenCalledWith("OPENAI", "hold", 100n, 30n);
    expect(transport).toHaveBeenCalledTimes(1);
    const body = JSON.parse(transport.mock.calls[0]![1].body);
    expect(body).toMatchObject({
      store: false,
      model,
      max_output_tokens: 2000,
      text: {
        format: {
          name: "orzell_" + area.toLowerCase() + "_desired_look_v1",
          strict: true,
        },
      },
    });
    expect(body.input[0].content).toEqual([
      { type: "input_text", text: "CURRENT_VISUAL_APPEARANCE" },
      {
        type: "input_image",
        image_url: "data:image/jpeg;base64," + currentJpeg.toString("base64"),
        detail: "low",
      },
      { type: "input_text", text: "DESIRED_VISUAL_APPEARANCE" },
      {
        type: "input_image",
        image_url: "data:image/jpeg;base64," + targetJpeg.toString("base64"),
        detail: "low",
      },
    ]);
    await expect(
      provider.compareDesiredLookForActor(input, {
        ...actor,
        event: { kind: "visual", id: "different-receipt" },
      }),
    ).rejects.toThrow("DESIRED_LOOK_OUTPUT_INVALID");
    expect(budget.settle).toHaveBeenCalledTimes(2);
    // Consent may disappear after admission/hold, immediately before transport.
    await expect(
      provider.compareDesiredLookForActor(
        input,
        { ...actor, event: { kind: "visual", id: "revoked-before-send" } },
        async () => {
          throw new Error("consent withdrawn");
        },
      ),
    ).rejects.toThrow("consent withdrawn");
    expect(transport).toHaveBeenCalledTimes(2);
    expect(budget.settle).toHaveBeenCalledTimes(2);
    expect(budget.markUnknown).toHaveBeenCalledWith("OPENAI", "hold");
    vi.stubEnv("NODE_ENV", "production");
    await expect(
      provider.compareDesiredLookForActor(input, actor),
    ).rejects.toThrow("DESIRED_LOOK_PROVIDER_ACCEPTANCE_REQUIRED");
    expect(transport).toHaveBeenCalledTimes(2);
  },
);
