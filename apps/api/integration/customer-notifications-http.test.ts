import { randomUUID } from "node:crypto";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import {
  MvpApiClient,
  markCustomerNotificationRead,
  readCustomerNotifications,
} from "@beauty-platform/types";
import { expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error(
    "Customer notification acceptance requires disposable CI PostgreSQL",
  );
}

it("isolates delivered customer notifications by recipient and business relationship", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const db = new PrismaClient({ datasourceUrl: databaseUrl });
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  let app: NestFastifyApplication | undefined;
  try {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const customer = new MvpApiClient(base);
    const other = new MvpApiClient(base);
    const actor = await customer.signIn(
      "register",
      "notices-" + key + "@example.test",
      password,
    );
    const stranger = await other.signIn(
      "register",
      "notices-other-" + key + "@example.test",
      password,
    );
    const account = await db.customer.findUniqueOrThrow({
      where: { userId: actor.id },
    });
    const otherAccount = await db.customer.findUniqueOrThrow({
      where: { userId: stranger.id },
    });
    const [business, unrelatedBusiness] = await Promise.all([
      db.business.create({
        data: { slug: "notices-" + key, name: "Test salon" },
      }),
      db.business.create({
        data: { slug: "notices-other-" + key, name: "Other test salon" },
      }),
    ]);
    const [profile, otherProfile] = await Promise.all([
      db.businessCustomer.create({
        data: { businessId: business.id, userCustomerId: account.id },
      }),
      db.businessCustomer.create({
        data: { businessId: business.id, userCustomerId: otherAccount.id },
      }),
    ]);
    const common = {
      businessId: business.id,
      userId: actor.id,
      channel: "IN_APP",
      status: "DELIVERED",
      recipient: actor.id,
      body: "Synthetic booking notice",
      metadata: {},
    } as const;
    const [own, wrongProfile, unrelated] = await Promise.all([
      db.notification.create({
        data: { ...common, customerId: profile.id, idempotencyKey: "own" },
      }),
      db.notification.create({
        data: {
          ...common,
          customerId: otherProfile.id,
          idempotencyKey: "wrong-profile",
        },
      }),
      db.notification.create({
        data: {
          ...common,
          businessId: unrelatedBusiness.id,
          idempotencyKey: "unrelated",
        },
      }),
      db.notification.create({
        data: { ...common, status: "SCHEDULED", idempotencyKey: "scheduled" },
      }),
    ]);

    const path = "/mvp/v1/customer/notifications";
    expect((await fetch(base + path)).status).toBe(401);
    const inbox = await readCustomerNotifications(customer);
    expect(inbox.items.map(({ id }) => id)).toEqual([own.id]);
    expect(inbox.unreadCount).toBe(1);
    expect(inbox.items[0]).not.toHaveProperty("recipient");
    expect((await readCustomerNotifications(other)).items).toEqual([]);
    await expect(
      readCustomerNotifications(other, own.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      markCustomerNotificationRead(other, own.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      markCustomerNotificationRead(customer, wrongProfile.id),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      markCustomerNotificationRead(customer, unrelated.id),
    ).rejects.toMatchObject({ status: 404 });
    await markCustomerNotificationRead(customer, own.id);
    const readAt = (await readCustomerNotifications(customer)).items[0]?.readAt;
    expect(readAt).toEqual(expect.any(String));
    await markCustomerNotificationRead(customer, own.id);
    expect(await readCustomerNotifications(customer)).toMatchObject({
      unreadCount: 0,
      items: [{ id: own.id, readAt }],
    });
  } finally {
    await app?.close();
    await db.$disconnect();
    vi.unstubAllEnvs();
  }
}, 30_000);
