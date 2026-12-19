import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import { PrivateCareController } from "../src/mvp/private-care.controller.js";
const url = process.env.STAGE32_TEST_DATABASE_URL;
if (
  url !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  url !== process.env.DATABASE_URL
)
  throw Error("Requires disposable CI database");
const verifyCareIsolation = async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const make = () =>
    db.user.create({
      data: {
        email: randomUUID() + "@example.test",
        passwordHash: "disabled",
        role: "CUSTOMER",
      },
    });
  const api = new PrivateCareController(db);
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  const a = await make(),
    b = await make();
  try {
    const input = {
      area: "hair" as const,
      revision: null,
      accepted: true,
      notice: "care-v1",
      goal: "A",
      step: "B",
      interval: -1,
      date: "2020-01-31",
      remind: true,
    };
    await expect(
      api.save(a, { ...input, accepted: false }),
    ).rejects.toMatchObject({ status: 403 });
    const [row] = await api.save(a, input);
    expect(row?.notice).toBe("care-v1");
    expect(row).not.toHaveProperty("ownerId");
    expect(await api.read(b)).toEqual([]);
    await expect(
      api.remove(b, { area: "hair", revision: row!.revision }),
    ).rejects.toMatchObject({ status: 409 });
    const change = { ...input, revision: row!.revision };
    const results = await Promise.allSettled([
      api.save(a, change),
      api.save(a, change),
    ]);
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(results.find((x) => x.status === "rejected")).toMatchObject({
      reason: { status: 409 },
    });
    const revision = (await api.read(a))[0]!.revision;
    await expect(
      api.progress(a, {
        area: "hair",
        revision,
        day: "2020-02-28",
        done: true,
      }),
    ).rejects.toMatchObject({ status: 400 });
    const [current] = await api.progress(a, {
      area: "hair",
      revision,
      day: "2020-02-29",
      done: true,
    });
    expect(current?.completed).toEqual(["2020-02-29"]);
    await api.save(a, { ...input, area: "skin" });
    await api.save(a, { ...input, area: "nail" });
    const remaining = await api.remove(a, {
      area: "hair",
      revision: current!.revision,
    });
    expect(remaining.map((x) => x.area).sort()).toEqual(["nail", "skin"]);
    const nail = remaining.find((x) => x.area === "nail")!;
    expect(await api.read(b)).toEqual([]);
    await expect(
      api.remove(b, { area: "nail", revision: nail.revision }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      api.save(a, {
        ...input,
        area: "nail",
        revision: nail.revision,
        accepted: false,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await db.user.update({
      where: { id: a.id },
      data: { accountDeletedAt: new Date() },
    });
    expect(await db.privateCarePlan.count({ where: { ownerId: a.id } })).toBe(
      0,
    );
  } finally {
    vi.unstubAllEnvs();
    await db.user.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    await db.$disconnect();
  }
};

// Bound the complete multi-step scenario on shared runners. Individual
// transaction, lock and HTTP deadlines remain unchanged.
it(
  "isolates care plans, serializes competing writes, removes each consent and purges on soft deletion",
  verifyCareIsolation,
  15_000,
);

it("commits report-sourced care only under a current exact owner grant; withdrawal wins before write", async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const notice = "Synthetic care source photo notice";
  for (const [key, value] of Object.entries({
    STAGE33_MVP_ENABLED: "true",
    MVP_PHOTO_POLICY_REVIEWED: "true",
    MVP_PHOTO_POLICY_VERSION: "hair-v1",
    MVP_PHOTO_NOTICE: notice,
    MVP_PHOTO_RETENTION_HOURS: "1",
    MVP_PHOTO_AUDIT_RETENTION_DAYS: "1",
  }))
    vi.stubEnv(key, value);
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
  const api = new PrivateCareController(db);
  try {
    const expiresAt = new Date(Date.now() + 1800000);
    const grant = await db.mvpPhotoConsent.create({
      data: {
        ownerId: a.id,
        policyVersion: "hair-v1",
        noticeHash: createHash("sha256").update(notice).digest("hex"),
        expiresAt,
        auditExpiresAt: new Date(Date.now() + 86400000),
      },
    });
    const photo = await db.mvpPhoto.create({
      data: {
        ownerId: a.id,
        consentId: grant.id,
        objectKey: "synthetic/" + randomUUID(),
        mime: "image/jpeg",
        bytes: 10,
        uploadExpiresAt: expiresAt,
        expiresAt,
      },
    });
    const output = {
      status: "PLAN",
      observations: ["Sentetik görünüm"],
      questions: [],
      steps: ["Bakımı görüş"],
      searchQuery: "saç bakımı",
      limitations: ["Sentetik kabul"],
    };
    const report = await db.mvpPhotoAnalysis.create({
      data: {
        ownerId: a.id,
        photoId: photo.id,
        intent: "synthetic",
        target: "synthetic",
        answers: [],
        status: "PLAN",
        provider: "OPENAI",
        model: "synthetic-only",
        attempts: 1,
        output,
        expiresAt,
      },
    });
    const source = {
      area: "HAIR" as const,
      sessionId: report.id,
      attempts: 1,
      expiresAt: expiresAt.toISOString(),
      step: output.steps[0]!,
    };
    const input = {
      area: "hair" as const,
      revision: null,
      accepted: true,
      notice: "care-v1",
      goal: "Sentetik",
      step: "Kullanıcının düzenlediği adım",
      interval: 0,
      date: "2027-01-01",
      remind: false,
      source,
    };
    for (const bad of [
      { ...source, attempts: 2 },
      { ...source, step: "Başka adım" },
      {
        ...source,
        expiresAt: new Date(expiresAt.getTime() - 1000).toISOString(),
      },
      { ...source, area: "SKIN" as const },
    ])
      await expect(
        api.save(a, { ...input, source: bad }),
      ).rejects.toMatchObject({ status: 409 });
    await expect(api.save(b, input)).rejects.toMatchObject({ status: 409 });
    expect(await api.read(a)).toEqual([]);
    const [saved] = await api.save(a, input);
    expect(saved?.step).toBe(input.step);
    expect(saved).not.toHaveProperty("source");
    expect(saved).not.toHaveProperty("ownerId");

    // Revoke under the exact same advisory lock. A concurrent save must see
    // the committed withdrawal, not the previous still-live report snapshot.
    let release!: () => void, locked!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const acquired = new Promise<void>((resolve) => (locked = resolve));
    const withdrawal = db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${"mvp-photo:" + a.id}))::text`;
      await tx.mvpPhotoConsent.update({
        where: { id: grant.id },
        data: { revokedAt: new Date() },
      });
      locked();
      await gate;
    });
    await acquired;
    const changed = api.save(a, {
      ...input,
      revision: saved!.revision,
      step: "Geri çekme sonrası yazılmamalı",
    });
    const result = expect(changed).rejects.toMatchObject({ status: 409 });
    release();
    await withdrawal;
    await result;
    expect(await api.read(a)).toEqual([saved]);
    // A user-entered plan has its own purpose, no originating AI dependency.
    const manual = await api.save(a, {
      ...input,
      source: undefined,
      revision: saved!.revision,
      step: "Kişisel adım",
    });
    expect(manual[0]?.step).toBe("Kişisel adım");
  } finally {
    vi.unstubAllEnvs();
    const ownerId = { in: [a.id, b.id] };
    await db.mvpPhotoAnalysis.deleteMany({ where: { ownerId } });
    await db.mvpPhoto.deleteMany({ where: { ownerId } });
    await db.mvpPhotoConsent.deleteMany({ where: { ownerId } });
    await db.user.deleteMany({ where: { id: { in: [a.id, b.id] } } });
    await db.$disconnect();
  }
}, 15_000);
