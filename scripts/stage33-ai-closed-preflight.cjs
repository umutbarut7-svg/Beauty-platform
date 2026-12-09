/* Offline negative acceptance only. Never fetch a provider or read a secret. */
"use strict";
const assert = require("node:assert/strict");
require("reflect-metadata");
const {
  OpenAiBeautyProvider,
} = require("./dist/mvp/providers/openai-beauty.provider.js");
const { MetricsService } = require("./dist/infrastructure/metrics.service.js");

async function main() {
  assert.equal(process.env.STAGE33_AI_CLOSED_PREFLIGHT, "confirmed");
  assert.equal(process.env.OPENAI_API_KEY, "synthetic-not-a-real-key");
  assert.equal(process.env.MVP_AI_ENABLED, "true");
  assert.ok(!process.env.AWS_ACCESS_KEY_ID);
  assert.ok(!process.env.AWS_SESSION_TOKEN);
  let requests = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    requests++;
    throw new Error("External request forbidden");
  };
  try {
    for (const mode of ["production", "test"]) {
      process.env.NODE_ENV = mode;
      const provider = new OpenAiBeautyProvider(new MetricsService());
      assert.equal(provider.canRequest(), false);
      const denied = (error) =>
        error?.message === "AI_COST_ADMISSION_REQUIRED";
      const image = {
        jpeg: Buffer.from("synthetic"),
        intent: "synthetic",
        target: "synthetic",
        answers: [],
      };
      await assert.rejects(provider.embed("synthetic"), denied);
      await assert.rejects(provider.analyze(image), denied);
      await assert.rejects(
        provider.embedForActor("synthetic", { actorId: "synthetic" }),
        denied,
      );
      await assert.rejects(
        provider.analyzeForActor(image, { actorId: "synthetic" }),
        denied,
      );
    }
    assert.equal(requests, 0);
    console.log("PASS: offline provider admission remains closed; zero calls");
  } finally {
    globalThis.fetch = originalFetch;
  }
}
main().catch(() => {
  console.error("FAIL: offline provider admission preflight");
  process.exitCode = 1;
});
