import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { expect, it } from "vitest";
import { cosmeticExpertOptions } from "../src/mvp/visual-expert-options.js";

const url = process.env.STAGE32_TEST_DATABASE_URL;
if (
  url !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  url !== process.env.DATABASE_URL
)
  throw new Error("Requires disposable integration database");

it("projects only actual assigned cosmetic experts with completed-service and public-rating evidence", async () => {
  const db = new PrismaClient({ datasourceUrl: url });
  const suffix = randomUUID(),
    ids: string[] = [];
  let customerUser: string | undefined;
  try {
    const business = await db.business.create({
      data: {
        name: "Synthetic visual expert fixture",
        slug: "visual-expert-" + suffix,
        isPublic: true,
        isVerified: true,
      },
    });
    ids.push(business.id);
    const unverified = await db.business.create({
      data: {
        name: "Synthetic private evidence guard",
        slug: "visual-expert-hidden-" + suffix,
        isPublic: true,
        isVerified: false,
      },
    });
    ids.push(unverified.id);
    const staff = await db.staff.create({
      data: {
        businessId: business.id,
        firstName: "Synthetic",
        lastName: "Professional",
        displayName: "Synthetic Professional",
      },
    });
    const location = await db.location.create({
      data: {
        businessId: business.id,
        name: "Synthetic location",
        address: "Fixture only",
        city: "Test City",
      },
    });
    await db.staffLocation.create({
      data: {
        businessId: business.id,
        staffId: staff.id,
        locationId: location.id,
      },
    });
    const makeService = async (
      businessId: string,
      categoryName: string,
      name: string,
      staffId: string,
    ) => {
      const cat = await db.serviceCategory.create({
        data: {
          businessId,
          name: categoryName,
          slug: randomUUID(),
        },
      });
      const service = await db.service.create({
        data: {
          businessId,
          categoryId: cat.id,
          name,
          slug: randomUUID(),
          durationMinutes: 30,
          price: "100",
          currency: "TRY",
        },
      });
      await db.staffProfileService.create({
        data: { businessId, staffId, serviceId: service.id },
      });
      return service;
    };
    const hair = await makeService(
      business.id,
      "Erkek Berberi",
      "Saç Kesimi",
      staff.id,
    );
    const skin = await makeService(
      business.id,
      "Cilt Bakımı",
      "Cilt Bakımı",
      staff.id,
    );
    const nail = await makeService(
      business.id,
      "Tırnak Bakımı",
      "Manikür",
      staff.id,
    );
    const clinical = await makeService(
      business.id,
      "Sağlık",
      "Cilt Bakımı",
      staff.id,
    );
    const otherStaff = await db.staff.create({
      data: {
        businessId: unverified.id,
        firstName: "Synthetic",
        lastName: "Hidden",
        displayName: "Synthetic Hidden",
      },
    });
    const otherLocation = await db.location.create({
      data: {
        businessId: unverified.id,
        name: "Fixture",
        address: "Fixture",
        city: "Test City",
      },
    });
    await db.staffLocation.create({
      data: {
        businessId: unverified.id,
        staffId: otherStaff.id,
        locationId: otherLocation.id,
      },
    });
    const other = await makeService(
      unverified.id,
      "Cilt Bakımı",
      "Cilt Bakımı",
      otherStaff.id,
    );
    const user = await db.user.create({
      data: {
        email: randomUUID() + "@example.test",
        role: "CUSTOMER",
        passwordHash: "disabled",
      },
    });
    customerUser = user.id;
    const customer = await db.customer.create({ data: { userId: user.id } });
    const startsAt = new Date(Date.now() - 86400000),
      endsAt = new Date(startsAt.getTime() + 1800000);
    const appointment = await db.appointment.create({
      data: {
        businessId: business.id,
        customerId: customer.id,
        staffId: staff.id,
        locationId: location.id,
        serviceId: skin.id,
        startsAt,
        endsAt,
        status: "COMPLETED",
        completedAt: endsAt,
        price: "100",
        currency: "TRY",
      },
    });
    await db.staffRating.create({
      data: {
        appointmentId: appointment.id,
        businessId: business.id,
        staffId: staff.id,
        score: 4,
      },
    });
    await db.appointment.create({
      data: {
        businessId: business.id,
        customerId: customer.id,
        staffId: staff.id,
        locationId: location.id,
        serviceId: skin.id,
        startsAt: new Date(startsAt.getTime() + 3600000),
        endsAt: new Date(endsAt.getTime() + 3600000),
        status: "CANCELLED",
        price: "100",
        currency: "TRY",
      },
    });
    for (const [area, service, term] of [
      ["HAIR", hair, "saç kesimi"],
      ["SKIN", skin, "cilt bakımı"],
      ["NAIL", nail, "manikür"],
    ] as const) {
      const result = await cosmeticExpertOptions(
        db as never,
        area,
        "synthetic-session",
        term,
      );
      const item = result.items.find(
        (r) =>
          r.businessId === business.id &&
          r.staffId === staff.id &&
          r.serviceId === service.id,
      );
      expect(item).toMatchObject({
        completedAppointments: area === "SKIN" ? 1 : 0,
        rating: { average: 4, count: 1 },
        approvedPortfolioCount: 0,
        cities: ["Test City"],
      });
      expect(
        result.items.some(
          (r) => r.serviceId === clinical.id || r.serviceId === other.id,
        ),
      ).toBe(false);
    }
    await db.business.update({
      where: { id: business.id },
      data: { discoveryRatingsHidden: true },
    });
    const hidden = await cosmeticExpertOptions(
      db as never,
      "SKIN",
      "synthetic-session",
      "cilt bakımı",
    );
    expect(
      hidden.items.find((r) => r.serviceId === skin.id)?.rating,
    ).toBeNull();
    await db.staffProfileService.update({
      where: { staffId_serviceId: { staffId: staff.id, serviceId: skin.id } },
      data: { isActive: false },
    });
    const closed = await cosmeticExpertOptions(
      db as never,
      "SKIN",
      "synthetic-session",
      "cilt bakımı",
    );
    expect(closed.items.some((r) => r.serviceId === skin.id)).toBe(false);
    expect(
      (
        await cosmeticExpertOptions(
          db as never,
          "SKIN",
          "synthetic-session",
          "dudak dolgusu",
        )
      ).status,
    ).toBe("CONSULTATION_UNCLEAR");
  } finally {
    await db.staffRating.deleteMany({ where: { businessId: { in: ids } } });
    await db.appointment.deleteMany({ where: { businessId: { in: ids } } });
    await db.staffProfileService.deleteMany({
      where: { businessId: { in: ids } },
    });
    await db.staffLocation.deleteMany({ where: { businessId: { in: ids } } });
    await db.service.deleteMany({ where: { businessId: { in: ids } } });
    await db.serviceCategory.deleteMany({ where: { businessId: { in: ids } } });
    await db.staff.deleteMany({ where: { businessId: { in: ids } } });
    await db.location.deleteMany({ where: { businessId: { in: ids } } });
    await db.business.deleteMany({ where: { id: { in: ids } } });
    if (customerUser) await db.user.delete({ where: { id: customerUser } });
    await db.$disconnect();
  }
});
