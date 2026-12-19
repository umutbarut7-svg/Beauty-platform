import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { VisualMatchesService } from "../src/mvp/visual-matches.service.js";
import { VisualService } from "../src/mvp/visual.service.js";
import {
  REUSABLE_VISUAL_NOTICE,
  DESIRED_LOOK_NOTICE,
  DESIRED_LOOK_COMPARISON_NOTICE,
  deriveDesiredLookComparison,
  visualFindingFields,
  type VisualArea,
} from "@beauty-platform/types";
import {
  reviewReferenceManifest,
  type ReviewedVisualReference,
} from "../src/mvp/providers/visual-reference-library.js";

const url = process.env.STAGE32_TEST_DATABASE_URL;
if (
  url !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  url !== process.env.DATABASE_URL
)
  throw Error("Requires disposable CI database");

it("isolates visual area, owner, consent, report and withdrawal through real PostgreSQL (synthetic transport)", async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const make = () =>
    db.user.create({
      data: {
        email: randomUUID() + "@example.test",
        passwordHash: "disabled",
        role: "CUSTOMER",
      },
    });
  const a = await make(),
    b = await make();
  const owners = [a.id, b.id];
  const set = (values: Record<string, string>) =>
    Object.entries(values).forEach(([k, v]) => vi.stubEnv(k, v));
  set({
    NODE_ENV: "test",
    STAGE33_MVP_ENABLED: "true",
    MVP_AI_ENABLED: "true",
    OPENAI_API_KEY: "synthetic",
    MVP_S3_ENABLED: "true",
    MVP_S3_BUCKET: "synthetic",
    AWS_REGION: "us-east-1",
  });
  const configure = (area: VisualArea) => {
    const prefix = area === "HAIR" ? "MVP_PHOTO_" : "MVP_" + area + "_PHOTO_";
    const vision = area === "HAIR" ? "VISION" : area + "_VISION";
    set({
      [prefix + "POLICY_REVIEWED"]: "true",
      [prefix + "POLICY_VERSION"]: area + "-v1",
      [prefix + "NOTICE"]: area + " notice",
      [prefix + "RETENTION_HOURS"]: "1",
      [prefix + "AUDIT_RETENTION_DAYS"]: "1",
      ["OPENAI_" + vision + "_MODEL"]: area + "-fixture",
      ["MVP_VISUAL_" + area + "_ENABLED"]: "true",
      ["MVP_AI_PUBLIC_" + vision + "_COST_CONFIGURATION_ID"]: area + "-rate",
      ["MVP_AI_" + vision + "_MAX_INPUT_TOKENS"]: "1000",
    });
  };
  configure("HAIR");
  const jpeg = Buffer.from("synthetic fixture only");
  const storage = {
    assertPrivateBucket: vi.fn(async () => {}),
    normalize: vi.fn(async () => jpeg),
    put: vi.fn(async () => {}),
    sanitizedJpeg: vi.fn(async () => jpeg),
  };
  // Entirely synthetic, no media files, sources or real approvals imported.
  const manifest = {
    dataset: "REFERENCE",
    area: "NAIL",
    version: randomUUID(),
    entries: [
      {
        id: "synthetic-entry",
        sourceKind: "LICENSED_WEB",
        sourceLocator: "https://reference.example.test/fixture",
        assetSha256: "a".repeat(64),
        license: "SYNTHETIC-ONLY",
        licenseEvidenceSha256: "b".repeat(64),
        permissionEvidenceSha256: "c".repeat(64),
        privacyEvidenceSha256: "d".repeat(64),
        expertReviewSha256: "e".repeat(64),
        expertRef: "synthetic-expert",
        purpose: "COSMETIC_CONTEXT",
        permission: "NONIDENTIFYING_LABELS_REVIEWED",
        tags: ["visible nail shape"],
      },
    ],
  };
  const revision = reviewReferenceManifest(manifest, "NAIL").revision;
  const ai = {
    canCompareDesiredLook: vi.fn(
      (area: VisualArea) =>
        area === "HAIR" &&
        process.env.MVP_VISUAL_HAIR_TARGET_COMPARISON_FIXTURE === "true",
    ),
    compareDesiredLookForActor: vi.fn(
      async (
        input: {
          area: VisualArea;
          currentJpeg: Buffer;
          targetJpeg: Buffer;
        },
        actor: { actorId: string },
        beforeSend: () => Promise<void>,
      ) => {
        expect(actor.actorId).toBe(a.id);
        await beforeSend();
        const values = Object.fromEntries(
          Object.entries(visualFindingFields(input.area)).map(
            ([key, field]) => [key, Object.keys(field.values)[0]],
          ),
        );
        return {
          provider: "OPENAI" as const,
          model: "synthetic-compare",
          comparison: deriveDesiredLookComparison(input.area, {
            area: input.area,
            current: values,
            target: values,
          })!,
        };
      },
    ),
    canRequest: vi.fn(() => true),
    analyzeForActor: vi.fn(
      async (input: {
        area: VisualArea;
        reference?: ReviewedVisualReference;
      }) => ({
        ...(input.reference
          ? { referenceRevision: input.reference.revision }
          : {}),
        provider: "OPENAI" as const,
        model: input.area + "-fixture",
        plan: {
          status: "PLAN" as const,
          observations: ["Sentetik"],
          questions: [],
          steps: ["Uzmanla görüş"],
          searchQuery: "bakım",
          limitations: ["Sentetik kabul"],
        },
      }),
    ),
  };
  const guard = {
    consume: vi.fn(async () => {}),
    assertOutput: vi.fn(),
    assertEnabled: vi.fn(async () => {}),
  };
  const abuse = { consume: vi.fn(async () => ({ allowed: true })) };
  const visual = new VisualService(
    db as never,
    storage as never,
    ai as never,
    guard as never,
    abuse as never,
  );
  try {
    await db.mvpVisualReferenceRelease.create({
      data: {
        digest: revision,
        area: "NAIL",
        manifest,
        approvedAt: new Date(Date.now() - 1000),
        expiresAt: new Date(Date.now() + 600000),
      },
    });
    vi.stubEnv("MVP_VISUAL_NAIL_REFERENCE_DIGEST", revision);
    expect(visual.capability("HAIR").available).toBe(true);
    expect(visual.capability("SKIN").available).toBe(false);
    await expect(
      visual.consent(a, {
        area: "SKIN",
        policyVersion: "HAIR-v1",
        accepted: true,
      }),
    ).rejects.toMatchObject({ status: 503 });
    expect(storage.assertPrivateBucket).not.toHaveBeenCalled();
    configure("SKIN");
    configure("NAIL");
    const create = async (area: VisualArea) => {
      const consent = await visual.consent(a, {
        area,
        policyVersion: area + "-v1",
        accepted: true,
      });
      expect(consent.area).toBe(area);
      const photo = await visual.upload(
        a,
        consent.id,
        jpeg,
        "image/jpeg",
        area,
      );
      expect(photo.area).toBe(area);
      const session = await visual.create(a, {
        area,
        photoId: photo.id,
        intent: "Bakım",
        target: "Görünüm",
      });
      expect(session.area).toBe(area);
      return { consent, photo, session };
    };
    const hair = await create("HAIR"),
      skin = await create("SKIN"),
      nail = await create("NAIL");
    await expect(
      visual.assertUploadConsent(a, skin.consent.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.assertUploadConsent(b, nail.consent.id, "NAIL"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.create(a, {
        area: "SKIN",
        photoId: hair.photo.id,
        intent: "Bakım",
        target: "Görünüm",
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.analyze(a, skin.session.id, [], 0, "NAIL"),
    ).rejects.toMatchObject({ status: 404 });
    expect(ai.analyzeForActor).not.toHaveBeenCalled();
    for (const [area, item] of [
      ["HAIR", hair],
      ["SKIN", skin],
      ["NAIL", nail],
    ] as const) {
      expect((await visual.list(a, area)).items.map((r) => r.id)).toEqual([
        item.session.id,
      ]);
      expect((await visual.list(b, area)).items).toEqual([]);
      expect((await visual.consents(a, area)).map((r) => r.id)).toEqual([
        item.consent.id,
      ]);
      const report = await visual.analyze(a, item.session.id, [], 0, area);
      expect(
        await db.mvpPhotoAnalysis.findUniqueOrThrow({
          where: { id: item.session.id },
          select: { referenceRevision: true },
        }),
      ).toEqual({ referenceRevision: area === "NAIL" ? revision : null });
      expect(report).toMatchObject({
        area,
        model: area + "-fixture",
        status: "PLAN",
      });
      expect(
        await visual.reportPreview(a, item.session.id, area),
      ).toMatchObject({ area, sessionId: item.session.id });
      await expect(
        visual.reportPreview(b, item.session.id, area),
      ).rejects.toMatchObject({ status: 404 });
    }
    expect(
      ai.analyzeForActor.mock.calls.map(([input]) => input.reference?.revision),
    ).toEqual([undefined, undefined, revision]);
    await db.mvpVisualReferenceRelease.update({
      where: { digest: revision },
      data: { revokedAt: new Date() },
    });
    const revokedReference = await create("NAIL");
    await expect(
      visual.analyze(a, revokedReference.session.id, [], 0, "NAIL"),
    ).rejects.toThrow("VISUAL_REFERENCE_REVIEW_REQUIRED");
    expect(ai.analyzeForActor).toHaveBeenCalledTimes(3);
    expect((await visual.comparison(b, "SKIN")).items).toEqual([]);
    const duplicate = await visual.create(a, {
      area: "SKIN",
      photoId: skin.photo.id,
      intent: "Bakım",
      target: "Görünüm",
    });
    await visual.analyze(a, duplicate.id, [], 0, "SKIN");
    expect((await visual.comparison(a, "SKIN")).items).toHaveLength(1);
    const later = await create("SKIN");
    await visual.analyze(a, later.session.id, [], 0, "SKIN");
    const comparison = await visual.comparison(a, "SKIN");
    expect(comparison.area).toBe("SKIN");
    expect(comparison.items).toHaveLength(2);
    expect(comparison.items[1]?.sessionId).toBe(later.session.id);
    expect(comparison.items[0]?.sessionId).not.toBe(later.session.id);
    expect(Object.keys(comparison.items[0]!).sort()).toEqual([
      "attempts",
      "sessionId",
      "storedAt",
    ]);
    expect((await visual.comparison(a, "NAIL")).items).toHaveLength(1);
    await expect(
      visual.get(a, skin.session.id, undefined, "NAIL"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.reportPreview(a, skin.session.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(visual.withdraw(b, skin.consent.id)).rejects.toMatchObject({
      status: 404,
    });
    await visual.withdraw(a, skin.consent.id);
    expect(
      (await visual.comparison(a, "SKIN")).items.map((x) => x.sessionId),
    ).toEqual([later.session.id]);
    await visual.withdraw(a, later.consent.id);
    expect((await visual.list(a, "SKIN")).items).toEqual([]);
    await expect(
      visual.reportPreview(a, skin.session.id, "SKIN"),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await visual.get(a, hair.session.id, undefined, "HAIR"),
    ).toMatchObject({ status: "PLAN" });
    expect(
      await visual.get(a, nail.session.id, undefined, "NAIL"),
    ).toMatchObject({ status: "PLAN" });
    // The target is an independently authorized photo, not a self-analysis
    // or Passport photo. No comparison or provider invocation occurs.
    const targetNotice = {
      area: "HAIR" as const,
      accepted: true as const,
      rightsConfirmed: true as const,
      policyVersion: "target-v1",
      acceptedNotice: DESIRED_LOOK_NOTICE,
      acceptedRetentionHours: 1,
    };
    vi.stubEnv("MVP_DESIRED_LOOK_DRAFT_ENABLED", "false");
    expect(visual.targetCapability("HAIR").available).toBe(false);
    await expect(visual.targetConsent(a, targetNotice)).rejects.toMatchObject({
      status: 503,
    });
    set({
      MVP_DESIRED_LOOK_DRAFT_ENABLED: "true",
      MVP_HAIR_TARGET_PHOTO_POLICY_REVIEWED: "true",
      MVP_HAIR_TARGET_PHOTO_POLICY_VERSION: "target-v1",
      MVP_HAIR_TARGET_PHOTO_NOTICE: DESIRED_LOOK_NOTICE,
      MVP_HAIR_TARGET_PHOTO_RETENTION_HOURS: "1",
      MVP_HAIR_TARGET_PHOTO_AUDIT_RETENTION_DAYS: "1",
    });
    expect(visual.targetCapability("HAIR").available).toBe(true);
    expect(visual.targetCapability("SKIN").available).toBe(false);
    await expect(
      visual.targetConsent(a, {
        ...targetNotice,
        rightsConfirmed: false,
      } as never),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visual.targetConsent(a, { ...targetNotice, acceptedRetentionHours: 2 }),
    ).rejects.toMatchObject({ status: 409 });
    const targetGrant = await visual.targetConsent(a, targetNotice);
    await expect(
      visual.assertUploadConsent(a, targetGrant.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.assertUploadConsent(a, hair.consent.id, "HAIR", "DESIRED_LOOK"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.assertUploadConsent(b, targetGrant.id, "HAIR", "DESIRED_LOOK"),
    ).rejects.toMatchObject({ status: 404 });
    const target = await visual.upload(
      a,
      targetGrant.id,
      jpeg,
      "image/jpeg",
      "HAIR",
      "DESIRED_LOOK",
    );
    expect(target.purpose).toBe("DESIRED_LOOK");
    await expect(
      visual.assertUploadConsent(a, targetGrant.id, "HAIR", "DESIRED_LOOK"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.upload(
        a,
        targetGrant.id,
        jpeg,
        "image/jpeg",
        "HAIR",
        "DESIRED_LOOK",
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visual.create(a, {
        area: "HAIR",
        photoId: target.id,
        intent: "Bakım",
        target: "Hedef",
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.targetPreview(b, hair.session.id, target.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.targetPreview(a, hair.session.id, hair.photo.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    // The source/target association is mandatory and durable, not an
    // arbitrary preview of any other target owned by this account.
    await expect(
      visual.targetPreview(a, hair.session.id, target.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      (await visual.desiredLookDraft(a, hair.session.id, "HAIR")).draft,
    ).toBeNull();
    const dto = {
      area: "HAIR" as const,
      expectedAttempt: 1,
      targetPhotoId: target.id,
    };
    await expect(
      visual.linkDesiredLook(b, hair.session.id, dto),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.linkDesiredLook(a, hair.session.id, {
        ...dto,
        expectedAttempt: 2,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visual.linkDesiredLook(a, hair.session.id, {
        ...dto,
        targetPhotoId: hair.photo.id,
      }),
    ).rejects.toMatchObject({ status: 404 });
    // Even direct internal DB insertion cannot assign a self-analysis photo.
    await expect(
      db.mvpDesiredLookDraft.create({
        data: {
          ownerId: a.id,
          sessionId: hair.session.id,
          targetPhotoId: hair.photo.id,
          attempts: 1,
          expiresAt: new Date(Date.now() + 30000),
        },
      }),
    ).rejects.toThrow();
    const linkedDraft = await visual.linkDesiredLook(a, hair.session.id, dto);
    expect(linkedDraft.draft).toMatchObject({
      targetPhotoId: target.id,
      consentId: targetGrant.id,
    });
    expect(await visual.linkDesiredLook(a, hair.session.id, dto)).toEqual(
      linkedDraft,
    );
    expect(await visual.desiredLookDraft(a, hair.session.id, "HAIR")).toEqual(
      linkedDraft,
    );
    const another = await visual.create(a, {
      area: "HAIR",
      photoId: hair.photo.id,
      intent: "Bakım",
      target: "Hedef",
    });
    await visual.analyze(a, another.id, [], 0, "HAIR");
    await expect(
      visual.linkDesiredLook(a, another.id, dto),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visual.targetPreview(a, another.id, target.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    const beforePreview = ai.analyzeForActor.mock.calls.length;
    expect(
      await visual.targetPreview(a, hair.session.id, target.id, "HAIR"),
    ).toMatchObject({
      targetPhotoId: target.id,
      sessionId: hair.session.id,
      area: "HAIR",
      comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED",
      jpeg: jpeg.toString("base64"),
    });
    expect(ai.analyzeForActor).toHaveBeenCalledTimes(beforePreview);
    // Separate reviewed pair authorization and independent metering. This is
    // a synthetic transport receipt, never a real appearance assessment.
    expect(visual.comparisonCapability("HAIR").available).toBe(false);
    const compareDto = {
      ...dto,
      policyVersion: "compare-v1",
      acceptedNotice: DESIRED_LOOK_COMPARISON_NOTICE,
      acceptedRetentionHours: 1,
      accepted: true as const,
    };
    await expect(
      visual.compareDesiredLook(a, hair.session.id, compareDto),
    ).rejects.toMatchObject({ status: 503 });
    set({
      MVP_VISUAL_HAIR_TARGET_COMPARISON_FIXTURE: "true",
      OPENAI_HAIR_TARGET_COMPARISON_MODEL: "synthetic-compare",
      MVP_HAIR_TARGET_COMPARE_POLICY_REVIEWED: "true",
      MVP_HAIR_TARGET_COMPARE_POLICY_VERSION: "compare-v1",
      MVP_HAIR_TARGET_COMPARE_NOTICE: DESIRED_LOOK_COMPARISON_NOTICE,
      MVP_HAIR_TARGET_COMPARE_RETENTION_HOURS: "1",
      MVP_HAIR_TARGET_COMPARE_AUDIT_RETENTION_DAYS: "1",
      MVP_AI_PUBLIC_HAIR_TARGET_COMPARISON_COST_CONFIGURATION_ID:
        "separate-compare-rate",
      MVP_AI_HAIR_TARGET_COMPARISON_MAX_INPUT_TOKENS: "8192",
    });
    expect(visual.comparisonCapability("HAIR").available).toBe(true);
    expect(
      (await visual.desiredLookComparison(a, hair.session.id, "HAIR")).status,
    ).toBe("NOT_REQUESTED");
    await expect(
      visual.compareDesiredLook(a, hair.session.id, {
        ...compareDto,
        acceptedNotice: "self consent",
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visual.compareDesiredLook(a, hair.session.id, {
        ...compareDto,
        targetPhotoId: hair.photo.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visual.compareDesiredLook(b, hair.session.id, compareDto),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visual.compareDesiredLook(a, hair.session.id, {
        ...compareDto,
        acceptedRetentionHours: 2,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(ai.compareDesiredLookForActor).not.toHaveBeenCalled();
    const comparisonReceipt = await visual.compareDesiredLook(
      a,
      hair.session.id,
      compareDto,
    );
    expect(comparisonReceipt).toMatchObject({
      status: "READY",
      targetPhotoId: target.id,
      comparison: { area: "HAIR", status: "CONSULTATION" },
    });
    expect(
      await visual.desiredLookComparison(a, hair.session.id, "HAIR"),
    ).toEqual(comparisonReceipt);
    expect(
      await visual.compareDesiredLook(a, hair.session.id, compareDto),
    ).toEqual(comparisonReceipt);
    expect(ai.compareDesiredLookForActor).toHaveBeenCalledTimes(1);
    const targetExperts = new VisualMatchesService(
      db as never,
      visual,
      {} as never,
    );
    const options = await targetExperts.targetExperts(
      a,
      hair.session.id,
      target.id,
      "HAIR",
      "1",
      "saç kesimi",
    );
    expect(options).toMatchObject({
      area: "HAIR",
      sessionId: hair.session.id,
      targetPhotoId: target.id,
      attempts: 1,
      serviceTerm: "saç kesimi",
      basis: "CUSTOMER_SELECTED_TARGET_SERVICE",
    });
    expect(Object.keys(options).sort()).toEqual([
      "area",
      "attempts",
      "basis",
      "items",
      "serviceTerm",
      "sessionId",
      "status",
      "targetPhotoId",
      "truncated",
    ]);
    // Grooming goals are explicitly chosen by the customer, never inferred
    // from the synthetic hair report. The current pair permission still gates them.
    const beardOptions = await targetExperts.targetExperts(
      a,
      hair.session.id,
      target.id,
      "HAIR",
      "1",
      "sakal tasarımı",
    );
    expect(beardOptions).toMatchObject({
      area: "HAIR",
      sessionId: hair.session.id,
      targetPhotoId: target.id,
      attempts: 1,
      serviceTerm: "sakal tasarımı",
      basis: "CUSTOMER_SELECTED_TARGET_SERVICE",
    });
    expect(
      beardOptions.items.every(
        (item) =>
          item.serviceName.toLocaleLowerCase("tr-TR") === "sakal tasarımı",
      ),
    ).toBe(true);
    for (const term of [
      "dudak dolgusu",
      "saç ekimi",
      "kaş tasarımı",
      "cilt bakımı",
      "",
    ]) {
      await expect(
        targetExperts.targetExperts(
          a,
          hair.session.id,
          target.id,
          "HAIR",
          "1",
          term,
        ),
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      targetExperts.targetExperts(
        a,
        hair.session.id,
        hair.photo.id,
        "HAIR",
        "1",
        "saç kesimi",
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      targetExperts.targetExperts(
        a,
        hair.session.id,
        target.id,
        "HAIR",
        "2",
        "saç kesimi",
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      targetExperts.targetExperts(
        b,
        hair.session.id,
        target.id,
        "HAIR",
        "1",
        "saç kesimi",
      ),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv(
      "MVP_HAIR_TARGET_COMPARE_NOTICE",
      DESIRED_LOOK_COMPARISON_NOTICE + " New scope",
    );
    expect(
      await visual.desiredLookComparison(a, hair.session.id, "HAIR"),
    ).toMatchObject({ status: "POLICY_CHANGED", comparison: null });
    await expect(
      targetExperts.targetExperts(
        a,
        hair.session.id,
        target.id,
        "HAIR",
        "1",
        "saç kesimi",
      ),
    ).rejects.toMatchObject({ status: 409 });
    vi.stubEnv(
      "MVP_HAIR_TARGET_COMPARE_NOTICE",
      DESIRED_LOOK_COMPARISON_NOTICE,
    );
    vi.stubEnv("MVP_VISUAL_HAIR_TARGET_COMPARISON_FIXTURE", "false");
    expect(
      await visual.withdrawDesiredLookComparison(a, hair.session.id, dto),
    ).toEqual({ status: "REVOKED", comparisonOutputCleared: true });
    expect(
      await db.mvpDesiredLookDraft.findFirst({
        where: { ownerId: a.id, sessionId: hair.session.id },
        select: { comparisonOutput: true, comparisonStatus: true },
      }),
    ).toEqual({ comparisonOutput: null, comparisonStatus: "REVOKED" });
    expect(
      (await visual.desiredLookDraft(a, hair.session.id, "HAIR")).draft
        ?.targetPhotoId,
    ).toBe(target.id);
    vi.stubEnv("MVP_VISUAL_HAIR_TARGET_COMPARISON_FIXTURE", "true");
    expect(
      await visual.compareDesiredLook(a, hair.session.id, compareDto),
    ).toMatchObject({ status: "REVOKED", comparison: null });
    await expect(
      targetExperts.targetExperts(
        a,
        hair.session.id,
        target.id,
        "HAIR",
        "1",
        "saç kesimi",
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      targetExperts.targetExperts(
        a,
        hair.session.id,
        target.id,
        "HAIR",
        "1",
        "sakal tasarımı",
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(ai.compareDesiredLookForActor).toHaveBeenCalledTimes(1);
    await visual.withdraw(a, targetGrant.id);
    expect(
      await db.mvpDesiredLookDraft.count({ where: { ownerId: a.id } }),
    ).toBe(0);
    expect(
      (await visual.desiredLookDraft(a, hair.session.id, "HAIR")).draft,
    ).toBeNull();
    await expect(
      visual.targetPreview(a, hair.session.id, target.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await visual.get(a, hair.session.id, undefined, "HAIR"),
    ).toMatchObject({ status: "PLAN" });
    const newTargetGrant = await visual.targetConsent(a, targetNotice);
    const newTargetPhoto = await visual.upload(
      a,
      newTargetGrant.id,
      jpeg,
      "image/jpeg",
      "HAIR",
      "DESIRED_LOOK",
    );
    await visual.linkDesiredLook(a, hair.session.id, {
      ...dto,
      targetPhotoId: newTargetPhoto.id,
    });
    storage.sanitizedJpeg.mockImplementationOnce(async () => {
      await visual.withdraw(a, hair.consent.id);
      return jpeg;
    });
    await expect(
      visual.compareDesiredLook(a, hair.session.id, {
        ...compareDto,
        targetPhotoId: newTargetPhoto.id,
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(ai.compareDesiredLookForActor).toHaveBeenCalledTimes(1);
    expect(
      await db.mvpDesiredLookDraft.count({ where: { ownerId: a.id } }),
    ).toBe(0);
    await expect(
      visual.desiredLookDraft(a, hair.session.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    expect(
      await db.mvpPhotoConsent.findUniqueOrThrow({
        where: { id: newTargetGrant.id },
        select: { revokedAt: true },
      }),
    ).toEqual({ revokedAt: null });
    await visual.withdraw(a, newTargetGrant.id);
    // Explicit durable consent: old single-use grants and old notice hashes
    // never gain new scope. Concurrent grants reuse the same expiry and ID.
    const reusableNotice =
      "Synthetic reviewed scope. " + REUSABLE_VISUAL_NOTICE;
    const durable = {
      area: "HAIR" as const,
      policyVersion: "HAIR-v1",
      accepted: true as const,
      reusable: true as const,
      acceptedNotice: reusableNotice,
    };
    await expect(visual.consent(a, durable)).rejects.toThrow(
      "PHOTO_NOTICE_CHANGED",
    );
    vi.stubEnv("MVP_PHOTO_NOTICE", reusableNotice);
    vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "2");
    expect(await visual.currentConsent(a, "HAIR")).toEqual({ consent: null });
    await expect(
      visual.consent(a, { ...durable, acceptedNotice: "old" }),
    ).rejects.toThrow("PHOTO_NOTICE_CHANGED");
    const [grant, concurrent] = await Promise.all([
      visual.consent(a, durable),
      visual.consent(a, durable),
    ]);
    expect(grant).toEqual(concurrent);
    expect(grant).toMatchObject({ reusable: true, area: "HAIR" });
    expect(await visual.currentConsent(a, "HAIR")).toEqual({ consent: grant });
    expect(await visual.currentConsent(b, "HAIR")).toEqual({ consent: null });
    expect(await visual.currentConsent(a, "SKIN")).toEqual({ consent: null });
    const linked = await visual.upload(a, grant.id, jpeg, "image/jpeg", "HAIR");
    const linkedSession = await visual.create(a, {
      area: "HAIR",
      photoId: linked.id,
      intent: "Bakım",
      target: "Görünüm",
    });
    const unused = await visual.upload(a, grant.id, jpeg, "image/jpeg", "HAIR");
    await expect(visual.discardUnusedPhoto(b, unused.id)).rejects.toMatchObject(
      { status: 404 },
    );
    expect(await visual.discardUnusedPhoto(a, linked.id)).toEqual({
      status: "LINKED",
    });
    expect(await visual.discardUnusedPhoto(a, unused.id)).toEqual({
      status: "REVOKED",
      physicalErasure: "PENDING_WORKER",
    });
    expect(
      await visual.get(a, linkedSession.id, undefined, "HAIR"),
    ).toMatchObject({ status: "CREATED" });
    expect(await visual.currentConsent(a, "HAIR")).toEqual({ consent: grant });
    await expect(
      visual.create(a, {
        area: "HAIR",
        photoId: unused.id,
        intent: "Bakım",
        target: "Görünüm",
      }),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "1");
    expect(await visual.currentConsent(a, "HAIR")).toEqual({ consent: null });
    await expect(
      visual.assertUploadConsent(a, grant.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv("MVP_PHOTO_RETENTION_HOURS", "2");
    vi.stubEnv("MVP_PHOTO_NOTICE", reusableNotice + " Scope changed");
    expect(await visual.currentConsent(a, "HAIR")).toEqual({ consent: null });
    await expect(
      visual.assertUploadConsent(a, grant.id, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
    vi.stubEnv("MVP_PHOTO_NOTICE", reusableNotice);
    await visual.withdraw(a, grant.id);
    expect(await visual.currentConsent(a, "HAIR")).toEqual({ consent: null });
    await expect(
      visual.get(a, linkedSession.id, undefined, "HAIR"),
    ).rejects.toMatchObject({ status: 404 });
  } finally {
    vi.unstubAllEnvs();
    // Explicit deletion order respects restricted photo/consent foreign keys.
    await db.mvpPhotoAnalysis.deleteMany({
      where: { ownerId: { in: owners } },
    });
    await db.mvpPhoto.deleteMany({ where: { ownerId: { in: owners } } });
    await db.mvpPhotoConsent.deleteMany({ where: { ownerId: { in: owners } } });
    await db.user.deleteMany({ where: { id: { in: owners } } });
    await db.mvpVisualReferenceRelease.deleteMany({
      where: { digest: revision },
    });
    await db.$disconnect();
  }
});
