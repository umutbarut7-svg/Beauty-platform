import { createHash } from "node:crypto";
import sharp from "sharp";
import {
  APPEARANCE_ALGORITHM,
  APPEARANCE_NOTICE,
  appearanceDescriptor,
  appearanceDistance,
  validAppearanceDescriptor,
} from "./visual-appearance-descriptor.js";
import { afterEach, expect, it, vi } from "vitest";
import type { VisualArea } from "@beauty-platform/types";
import { MetricsService } from "../../infrastructure/metrics.service.js";
import { OpenAiBeautyProvider } from "./openai-beauty.provider.js";
import {
  loadVisualReference,
  referenceForDispatch,
  reviewReferenceManifest,
  selectAppearanceReference,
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

// Synthetic patterns, never customer images, licenses or validated labels.
async function pattern(kind: "stripes" | "checks") {
  const data = Buffer.alloc(64 * 64 * 3);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const value = (kind === "stripes" ? Math.floor(x / 8) % 2 : (x + y) % 2)
        ? 200
        : 40;
      data.fill(value, (y * 64 + x) * 3, (y * 64 + x + 1) * 3);
    }
  return sharp(data, { raw: { width: 64, height: 64, channels: 3 } })
    .png()
    .toBuffer();
}

it.each(["HAIR", "SKIN", "NAIL"] as const)(
  "retrieves only locally similar %s references using separately accepted policy",
  async (area) => {
    const doc = fixture(area);
    const stripes = await pattern("stripes"),
      checks = await pattern("checks");
    const a = (await appearanceDescriptor(area, stripes))!;
    const b = (await appearanceDescriptor(area, checks))!;
    expect(validAppearanceDescriptor(area, a)).toBe(true);
    expect(validAppearanceDescriptor(area, b)).toBe(true);
    expect(appearanceDistance(area, a, a)).toBe(0);
    expect(appearanceDistance(area, a, b)).toBeGreaterThan(0.1);
    const otherTags = {
      HAIR: "straight texture",
      SKIN: "cosmetic hydration context",
      NAIL: "polish appearance",
    };
    const notice = APPEARANCE_NOTICE;
    const policyVersion = "synthetic-appearance-v2",
      noticeHash = createHash("sha256").update(notice).digest("hex");
    const index = {
      algorithm: APPEARANCE_ALGORITHM,
      validationIndexSha256: "1".repeat(64),
      evaluationEvidenceSha256: "2".repeat(64),
      policyVersion,
      noticeHash,
      maxDistance: 0.1,
      descriptors: [
        { id: "fixture", values: a },
        { id: "other", values: b },
      ],
    };
    const first = {
      ...doc.entries[0]!,
      permission: "NONIDENTIFYING_APPEARANCE_FEATURES_REVIEWED",
    };
    const indexed = {
      ...doc,
      entries: [
        first,
        {
          ...first,
          id: "other",
          assetSha256: "9".repeat(64),
          tags: [otherTags[area]],
        },
      ],
      appearanceIndex: index,
    };
    const reviewed = reviewReferenceManifest(indexed, area);
    const prefix = area === "HAIR" ? "MVP_PHOTO_" : "MVP_" + area + "_PHOTO_";
    for (const [key, value] of Object.entries({
      [prefix + "POLICY_REVIEWED"]: "true",
      [prefix + "POLICY_VERSION"]: policyVersion,
      [prefix + "NOTICE"]: notice,
      [prefix + "RETENTION_HOURS"]: "24",
      [prefix + "AUDIT_RETENTION_DAYS"]: "30",
      ["MVP_VISUAL_" + area + "_REFERENCE_DIGEST"]: reviewed.revision,
    }))
      vi.stubEnv(key, value);
    expect(reviewed.tags).toEqual([]);
    expect(() =>
      reviewReferenceManifest({ ...indexed, entries: doc.entries }, area),
    ).toThrow();
    expect(() =>
      reviewReferenceManifest(
        {
          ...indexed,
          appearanceIndex: {
            ...index,
            descriptors: [
              { id: "fixture", values: a },
              { id: "fixture", values: b },
            ],
          },
        },
        area,
      ),
    ).toThrow();
    const consent = { policyVersion, noticeHash };
    await expect(
      selectAppearanceReference(reviewed, stripes, consent),
    ).rejects.toThrow();
    const admitted = await loadVisualReference(dbFor(indexed) as never, area);
    expect(() => referenceForDispatch(area, admitted, stripes)).toThrow();
    await expect(
      selectAppearanceReference(admitted, stripes, {
        ...consent,
        policyVersion: "old",
      }),
    ).rejects.toThrow();
    await expect(
      selectAppearanceReference(admitted, stripes, {
        ...consent,
        noticeHash: "0".repeat(64),
      }),
    ).rejects.toThrow();
    const stripeMatch = await selectAppearanceReference(
      admitted,
      stripes,
      consent,
    );
    expect(referenceForDispatch(area, stripeMatch, stripes)).toEqual([
      tags[area],
    ]);
    expect(Object.keys(stripeMatch!).sort()).toEqual([
      "area",
      "revision",
      "tags",
    ]);
    expect(() => referenceForDispatch(area, stripeMatch, checks)).toThrow();
    const checkMatch = await selectAppearanceReference(
      admitted,
      checks,
      consent,
    );
    expect(referenceForDispatch(area, checkMatch, checks)).toEqual([
      otherTags[area],
    ]);
    const malformed = Buffer.from("not an image");
    const abstention = await selectAppearanceReference(
      admitted,
      malformed,
      consent,
    );
    expect(referenceForDispatch(area, abstention, malformed)).toBeUndefined();
    expect(abstention?.revision).toBe(reviewed.revision);
    vi.stubEnv(prefix + "NOTICE", "Unrelated photo notice");
    await expect(
      selectAppearanceReference(admitted, stripes, consent),
    ).rejects.toThrow();
  },
);
