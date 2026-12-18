import { afterEach, expect, it, vi } from "vitest";
import type { VisualArea } from "@beauty-platform/types";
import { MetricsService } from "../../infrastructure/metrics.service.js";
import { OpenAiBeautyProvider } from "./openai-beauty.provider.js";
import {
  loadVisualReference,
  referenceForDispatch,
  reviewReferenceManifest,
} from "./visual-reference-library.js";

afterEach(() => vi.unstubAllEnvs());

const tags = {
  HAIR: "wavy texture",
  SKIN: "cosmetic texture appearance",
  NAIL: "visible nail shape",
} as const;
// Synthetic metadata only: these are not real licenses or evidence.
function fixture(area: VisualArea) {
  return {
    dataset: "REFERENCE",
    area,
    version: "synthetic-v1",
    entries: [
      {
        id: "fixture",
        assetSha256: "a".repeat(64),
        sourceKind: "LICENSED_WEB",
        sourceLocator: "https://reference.example.test/fixture",
        license: "SYNTHETIC-ONLY",
        licenseEvidenceSha256: "b".repeat(64),
        permissionEvidenceSha256: "c".repeat(64),
        privacyEvidenceSha256: "d".repeat(64),
        expertReviewSha256: "e".repeat(64),
        expertRef: "synthetic-expert",
        purpose: "COSMETIC_CONTEXT",
        permission: "NONIDENTIFYING_LABELS_REVIEWED",
        tags: [tags[area]],
      },
    ],
  };
}
const dbFor = (manifest: unknown) => ({
  mvpVisualReferenceRelease: {
    findFirst: vi.fn().mockResolvedValue({ manifest }),
  },
});

it("keeps reference selection disabled by default and refuses unapproved, altered, holdout, live or cross-area data", async () => {
  const doc = fixture("HAIR");
  const db = dbFor(doc);
  vi.stubEnv("MVP_VISUAL_HAIR_REFERENCE_DIGEST", "");
  expect(await loadVisualReference(db as never, "HAIR")).toBeUndefined();
  expect(db.mvpVisualReferenceRelease.findFirst).not.toHaveBeenCalled();
  for (const invalid of [
    { ...doc, dataset: "VALIDATION" },
    { ...doc, dataset: "LIVE_CUSTOMER" },
    { ...doc, area: "SKIN" },
    { ...doc, entries: [{ ...doc.entries[0], permissionEvidenceSha256: "" }] },
    { ...doc, entries: [{ ...doc.entries[0], tags: ["diagnose disease"] }] },
    {
      ...doc,
      entries: [
        {
          ...doc.entries[0],
          sourceLocator: "https://reference.example.test/?private=1",
        },
      ],
    },
    { ...doc, entries: [doc.entries[0], doc.entries[0]] },
  ])
    expect(() => reviewReferenceManifest(invalid, "HAIR")).toThrow(
      "VISUAL_REFERENCE_REVIEW_REQUIRED",
    );
  const reviewed = reviewReferenceManifest(doc, "HAIR");
  vi.stubEnv("MVP_VISUAL_HAIR_REFERENCE_DIGEST", reviewed.revision);
  // Computing a digest is NOT permission to dispatch.
  expect(() => referenceForDispatch("HAIR", reviewed)).toThrow();
  const admitted = await loadVisualReference(db as never, "HAIR");
  expect(referenceForDispatch("HAIR", admitted)).toEqual([tags.HAIR]);
  expect(() =>
    referenceForDispatch("HAIR", { ...admitted!, tags: ["straight texture"] }),
  ).toThrow();
  expect(() => referenceForDispatch("SKIN", admitted)).toThrow();
  expect(db.mvpVisualReferenceRelease.findFirst).toHaveBeenCalledWith({
    where: {
      digest: reviewed.revision,
      area: "HAIR",
      approvedAt: { lte: expect.any(Date) },
      expiresAt: { gt: expect.any(Date) },
      revokedAt: null,
    },
    select: { manifest: true },
  });
  db.mvpVisualReferenceRelease.findFirst.mockResolvedValueOnce(null);
  await expect(loadVisualReference(db as never, "HAIR")).rejects.toThrow();
  db.mvpVisualReferenceRelease.findFirst.mockResolvedValueOnce({
    manifest: { ...doc, version: "changed" },
  });
  await expect(loadVisualReference(db as never, "HAIR")).rejects.toThrow();
});

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "includes only approved %s taxonomy in the cost-gated synthetic request",
  async (area) => {
    const doc = fixture(area),
      reviewed = reviewReferenceManifest(doc, area);
    const vision = area === "HAIR" ? "VISION" : area + "_VISION";
    const model = area + "-synthetic";
    for (const [key, value] of Object.entries({
      NODE_ENV: "test",
      MVP_AI_ENABLED: "true",
      OPENAI_API_KEY: "synthetic",
      ["OPENAI_" + vision + "_MODEL"]: model,
      ["MVP_VISUAL_" + area + "_ENABLED"]: "true",
      ["MVP_AI_PUBLIC_" + vision + "_COST_CONFIGURATION_ID"]: "synthetic-rate",
      ["MVP_AI_" + vision + "_MAX_INPUT_TOKENS"]: "8192",
      ["MVP_VISUAL_" + area + "_REFERENCE_DIGEST"]: reviewed.revision,
    }))
      vi.stubEnv(key, value);
    const reference = await loadVisualReference(dbFor(doc) as never, area);
    const plan = {
      status: "PLAN",
      observations: ["Sentetik"],
      questions: [],
      steps: ["Uzmanla görüş"],
      searchQuery: "bakım",
      limitations: ["Sentetik sınır"],
    };
    const response = {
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
              text: JSON.stringify(area === "HAIR" ? plan : { ...plan, area }),
            },
          ],
        },
      ],
      usage: { input_tokens: 12, output_tokens: 8, total_tokens: 20 },
    };
    const transport = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response(JSON.stringify(response)));
    const budget = {
      reserve: vi.fn(async () => ({ provider: "OPENAI", id: "hold" })),
      dispatch: vi.fn(async () => {}),
      settle: vi.fn(async () => {}),
      markUnknown: vi.fn(async () => {}),
    };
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
    await expect(
      provider.analyzeForActor(input, { actorId: "owner" }),
    ).rejects.toThrow("VISUAL_REFERENCE_REVIEW_REQUIRED");
    expect(transport).not.toHaveBeenCalled();
    const result = await provider.analyzeForActor(
      { ...input, reference },
      { actorId: "owner" },
    );
    expect(result.referenceRevision).toBe(reviewed.revision);
    expect(result.plan).toEqual(plan);
    const body = JSON.parse(String(transport.mock.calls[0]?.[1]?.body));
    expect(
      JSON.parse(body.input[0].content[0].text).reviewedReferenceTaxonomy,
    ).toEqual([tags[area]]);
    expect(body.instructions).toContain("not evidence about this customer");
    expect(
      body.input[0].content.filter(
        (c: { type: string }) => c.type === "input_image",
      ),
    ).toHaveLength(1);
    expect(JSON.stringify(body)).not.toContain("reference.example.test");
    expect(JSON.stringify(body)).not.toContain("synthetic-expert");
    expect(JSON.stringify(body)).not.toContain(reviewed.revision);
    expect(budget.reserve).toHaveBeenCalledWith(
      expect.objectContaining({ maxInputTokens: 8192n }),
    );
    vi.stubEnv("NODE_ENV", "production");
    expect(provider.canRequest("responses", area)).toBe(false);
    await expect(
      provider.analyzeForActor({ ...input, reference }, { actorId: "owner" }),
    ).rejects.toThrow("AI_COST_ADMISSION_REQUIRED");
    expect(transport).toHaveBeenCalledTimes(1);
  },
);
