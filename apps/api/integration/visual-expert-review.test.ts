import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, it, vi } from "vitest";
import {
  EXPERT_REVIEW_POLICY_VERSION,
  VISUAL_FINDING_SCHEMA,
  visualFindingFields,
} from "@beauty-platform/types";
import { PermissionsService } from "../src/auth/permissions.service.js";
import { VisualExpertReviewService } from "../src/mvp/visual-expert-review.service.js";

const url = process.env.STAGE32_TEST_DATABASE_URL;
if (
  url !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  url !== process.env.DATABASE_URL
)
  throw new Error("Requires disposable CI database");

it("scopes expert review to explicit owner, report and assignment; preserves original and withdraws access permanently", async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const users: string[] = [];
  let businessId: string | undefined;
  const notice = "Synthetic hair notice";
  for (const [key, value] of Object.entries({
    STAGE33_MVP_ENABLED: "true",
    ORZELL_APPOINTMENT_MESSAGING_ENABLED: "true",
    MVP_PHOTO_POLICY_REVIEWED: "true",
    MVP_PHOTO_POLICY_VERSION: "hair-v1",
    MVP_PHOTO_NOTICE: notice,
    MVP_PHOTO_RETENTION_HOURS: "1",
    MVP_PHOTO_AUDIT_RETENTION_DAYS: "1",
  }))
    vi.stubEnv(key, value);
  const makeUser = async (role: "STAFF" | "CUSTOMER") => {
    const user = await db.user.create({
      data: {
        email: randomUUID() + "@example.test",
        passwordHash: "disabled",
        role,
      },
    });
    users.push(user.id);
    return user;
  };
  const reviews = new VisualExpertReviewService(
    db as never,
    new PermissionsService(db as never),
  );
  try {
    const owner = await makeUser("CUSTOMER");
    const stranger = await makeUser("CUSTOMER");
    const expert = await makeUser("STAFF");
    const otherExpert = await makeUser("STAFF");
    const customer = await db.customer.create({ data: { userId: owner.id } });
    const business = await db.business.create({
      data: { name: "Synthetic review", slug: randomUUID() },
    });
    businessId = business.id;
    const makeStaff = async (userId: string, displayName: string) => {
      await db.businessMember.create({
        data: { businessId: business.id, userId, role: "STAFF" },
      });
      return db.staff.create({
        data: {
          businessId: business.id,
          userId,
          firstName: "Synthetic",
          lastName: "Expert",
          displayName,
        },
      });
    };
    const staff = await makeStaff(expert.id, "Synthetic Expert One");
    const replacement = await makeStaff(otherExpert.id, "Synthetic Expert Two");
    const category = await db.serviceCategory.create({
      data: {
        businessId: business.id,
        name: "Erkek Berberi",
        slug: randomUUID(),
      },
    });
    const service = await db.service.create({
      data: {
        businessId: business.id,
        categoryId: category.id,
        name: "Saç Kesimi",
        slug: randomUUID(),
        durationMinutes: 30,
        price: "100",
        currency: "TRY",
      },
    });
    const visit = await db.appointment.create({
      data: {
        businessId: business.id,
        customerId: customer.id,
        serviceId: service.id,
        staffId: staff.id,
        startsAt: new Date(Date.now() + 60_000),
        endsAt: new Date(Date.now() + 1_860_000),
        status: "CONFIRMED",
        price: "100",
        currency: "TRY",
      },
    });
    const expiresAt = new Date(Date.now() + 3_000_000);
    const consent = await db.mvpPhotoConsent.create({
      data: {
        ownerId: owner.id,
        policyVersion: "hair-v1",
        noticeHash: createHash("sha256").update(notice).digest("hex"),
        expiresAt,
        auditExpiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    const photo = await db.mvpPhoto.create({
      data: {
        ownerId: owner.id,
        consentId: consent.id,
        objectKey: "synthetic/" + randomUUID(),
        mime: "image/jpeg",
        bytes: 10,
        uploadExpiresAt: expiresAt,
        expiresAt,
      },
    });
    const output = {
      status: "PLAN",
      observations: ["Sentetik saç görünümü"],
      questions: [],
      steps: ["Bakım seçeneklerini görüş"],
      searchQuery: "saç bakımı",
      limitations: ["Sentetik kabul"],
      findings: {
        schema: VISUAL_FINDING_SCHEMA,
        area: "HAIR",
        values: Object.fromEntries(
          Object.entries(visualFindingFields("HAIR")).map(([key, field]) => [
            key,
            Object.keys(field.values)[0],
          ]),
        ),
      },
    };
    const analysis = await db.mvpPhotoAnalysis.create({
      data: {
        ownerId: owner.id,
        photoId: photo.id,
        intent: "synthetic",
        target: "synthetic",
        answers: {},
        status: "PLAN",
        provider: "OPENAI",
        model: "synthetic-only",
        attempts: 1,
        output,
        expiresAt,
      },
    });
    const options = await reviews.options(owner, business.id, visit.id);
    expect(options.recipientName).toBe(staff.displayName);
    expect(options.reports.map((r) => r.analysisId)).toEqual([analysis.id]);
    expect(options.reports[0]?.alreadyShared).toBe(false);
    expect(options.reports[0]?.report).toEqual({
      observations: output.observations,
      steps: output.steps,
      limitations: output.limitations,
      findings: output.findings,
    });
    await expect(
      reviews.options(stranger, business.id, visit.id),
    ).rejects.toMatchObject({ status: 404 });
    const input = {
      analysisId: analysis.id,
      area: "HAIR" as const,
      accepted: true as const,
      policyVersion: EXPERT_REVIEW_POLICY_VERSION,
      requestId: randomUUID(),
      expectedRecipientId: options.recipientId,
      sourceFingerprint: options.reports[0]!.sourceFingerprint,
    };
    await expect(
      reviews.share(owner, business.id, visit.id, {
        ...input,
        policyVersion: "visual-expert-review-v1",
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      reviews.share(owner, business.id, visit.id, {
        ...input,
        expectedRecipientId: "0".repeat(64),
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      reviews.share(owner, business.id, visit.id, {
        ...input,
        sourceFingerprint: "0".repeat(64),
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      reviews.share(stranger, business.id, visit.id, input),
    ).rejects.toMatchObject({ status: 404 });
    const shared = (await reviews.share(owner, business.id, visit.id, input))!;
    // Another client refreshing options must see the existing grant without
    // relying on any previously loaded review history or asking consent again.
    expect(
      (await reviews.options(owner, business.id, visit.id)).reports[0]
        ?.alreadyShared,
    ).toBe(true);
    expect((await reviews.share(owner, business.id, visit.id, input))?.id).toBe(
      shared.id,
    );
    await expect(
      reviews.share(owner, business.id, visit.id, {
        ...input,
        requestId: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    const assigned = await reviews.assigned(expert, business.id, visit.id);
    expect(assigned.items).toHaveLength(1);
    expect(assigned.items[0]?.report).toEqual(options.reports[0]?.report);
    expect(assigned.items[0]).not.toHaveProperty("sourceReportId");
    expect(JSON.stringify(assigned)).not.toContain(photo.objectKey);
    await expect(
      reviews.assigned(otherExpert, business.id, visit.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      reviews.assigned(expert, randomUUID(), visit.id),
    ).rejects.toMatchObject({ status: 404 });
    const note = {
      kind: "CORRECTION" as const,
      note: "Sentetik uzman düzeltmesi",
      requestId: randomUUID(),
    };
    await expect(
      reviews.append(otherExpert, business.id, visit.id, shared.id, note),
    ).rejects.toMatchObject({ status: 404 });
    const first = await reviews.append(
      expert,
      business.id,
      visit.id,
      shared.id,
      note,
    );
    expect(
      await reviews.append(expert, business.id, visit.id, shared.id, note),
    ).toEqual(first);
    await expect(
      reviews.append(expert, business.id, visit.id, shared.id, {
        ...note,
        note: "Değişen not",
      }),
    ).rejects.toMatchObject({ status: 409 });
    const second = await reviews.append(
      expert,
      business.id,
      visit.id,
      shared.id,
      {
        kind: "APPROVED",
        note: "Sentetik kozmetik bakım önerisi onayı",
        requestId: randomUUID(),
      },
    );
    expect(second.ordinal).toBe(2);
    expect((await reviews.mine(owner, {})).items[0]?.reviews).toEqual([
      first,
      second,
    ]);
    expect((await reviews.mine(stranger, {})).items).toEqual([]);
    expect(
      (
        await db.mvpPhotoAnalysis.findUniqueOrThrow({
          where: { id: analysis.id },
        })
      ).output,
    ).toEqual(output);
    await expect(
      db.visualExpertReview.update({
        where: { id: first.id },
        data: { note: "Not değiştirilemez" },
      }),
    ).rejects.toThrow();
    await expect(reviews.withdraw(stranger, shared.id)).rejects.toMatchObject({
      status: 404,
    });

    await db.appointment.update({
      where: { id: visit.id },
      data: { staffId: replacement.id },
    });
    expect(
      (await reviews.options(owner, business.id, visit.id)).reports[0]
        ?.alreadyShared,
    ).toBe(false);
    expect(
      (await reviews.assigned(otherExpert, business.id, visit.id)).items,
    ).toEqual([]);
    await db.appointment.update({
      where: { id: visit.id },
      data: { staffId: staff.id },
    });
    expect(
      (await reviews.assigned(expert, business.id, visit.id)).items,
    ).toEqual([]);
    await expect(
      reviews.share(owner, business.id, visit.id, input),
    ).rejects.toMatchObject({ status: 409 });
    const regrant = (await reviews.share(owner, business.id, visit.id, {
      ...input,
      requestId: randomUUID(),
    }))!;
    expect(regrant.id).not.toBe(shared.id);
    await reviews.withdraw(owner, regrant.id);
    expect(
      (await reviews.options(owner, business.id, visit.id)).reports[0]
        ?.alreadyShared,
    ).toBe(false);
    expect(
      (await reviews.assigned(expert, business.id, visit.id)).items,
    ).toEqual([]);
    await expect(
      reviews.append(expert, business.id, visit.id, regrant.id, note),
    ).rejects.toMatchObject({ status: 404 });
    const disabledGrant = (await reviews.share(owner, business.id, visit.id, {
      ...input,
      requestId: randomUUID(),
    }))!;
    await db.staff.update({
      where: { id: staff.id },
      data: { isActive: false },
    });
    await db.staff.update({
      where: { id: staff.id },
      data: { isActive: true },
    });
    expect(
      (await reviews.assigned(expert, business.id, visit.id)).items,
    ).toEqual([]);
    expect(
      (
        await db.visualExpertShare.findUniqueOrThrow({
          where: { id: disabledGrant.id },
        })
      ).revokedAt,
    ).not.toBeNull();
    const finalGrant = (await reviews.share(owner, business.id, visit.id, {
      ...input,
      requestId: randomUUID(),
    }))!;
    await reviews.append(expert, business.id, visit.id, finalGrant.id, note);
    // Same operation as an offline private-data quarantine, with no provider calls.
    await db.mvpPhotoConsent.update({
      where: { id: consent.id },
      data: { revokedAt: new Date() },
    });
    expect(
      await db.visualExpertShare.count({ where: { ownerId: owner.id } }),
    ).toBe(0);
    expect(
      await db.visualExpertReview.count({ where: { shareId: finalGrant.id } }),
    ).toBe(0);
    expect((await reviews.mine(owner, {})).items).toEqual([]);
  } finally {
    await db.mvpPhotoAnalysis.deleteMany({ where: { ownerId: { in: users } } });
    await db.mvpPhoto.deleteMany({ where: { ownerId: { in: users } } });
    await db.mvpPhotoConsent.deleteMany({ where: { ownerId: { in: users } } });
    if (businessId) {
      await db.appointment.deleteMany({ where: { businessId } });
      await db.service.deleteMany({ where: { businessId } });
      await db.serviceCategory.deleteMany({ where: { businessId } });
      await db.staff.deleteMany({ where: { businessId } });
      await db.business.delete({ where: { id: businessId } });
    }
    await db.customer.deleteMany({ where: { userId: { in: users } } });
    await db.user.deleteMany({ where: { id: { in: users } } });
    vi.unstubAllEnvs();
    await db.$disconnect();
  }
}, 30_000);
