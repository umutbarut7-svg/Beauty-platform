import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { MvpApiClient } from "@beauty-platform/types";
import { PrismaClient } from "@prisma/client";
import { hash } from "bcryptjs";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Business verification requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("keeps verification evidence tenant-scoped and requires an independent reviewer", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const owner = await db.user.create({
    data: {
      email: `verification-owner-${key}@example.test`,
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const reviewer = await db.user.create({
    data: {
      email: `verification-reviewer-${key}@example.test`,
      role: "SUPER_ADMIN",
      passwordHash,
    },
  });
  const outside = await db.user.create({
    data: {
      email: `verification-outside-${key}@example.test`,
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const business = await db.business.create({
    data: { name: "Synthetic verification", slug: `verification-${key}` },
  });
  const ownership = await db.businessMember.create({
    data: { businessId: business.id, userId: owner.id, role: "BUSINESS_OWNER" },
  });
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  vi.stubEnv("MVP_VERIFICATION_POLICY_REVIEWED", "false");
  let app: NestFastifyApplication | undefined;
  try {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    let cache = "";
    const ownerClient = new MvpApiClient(base, async (...args) => {
      const response = await fetch(...args);
      cache = response.headers.get("cache-control") ?? "";
      return response;
    });
    const reviewerClient = new MvpApiClient(base);
    const outsiderClient = new MvpApiClient(base);
    await ownerClient.signIn("login", owner.email, password);
    await reviewerClient.signIn("login", reviewer.email, password);
    await outsiderClient.signIn("login", outside.email, password);
    const path = `/mvp/v1/businesses/${business.id}/verification`;
    const body = {
      policyVersion: "ci-v1",
      answers: { reference: "Synthetic proof" },
    };
    expect(await ownerClient.request("/mvp/v1/verification/policy")).toEqual({
      automatic: false,
      policy: null,
    });
    await expect(ownerClient.request(path, "POST", body)).rejects.toMatchObject(
      { status: 503 },
    );

    vi.stubEnv("MVP_VERIFICATION_POLICY_REVIEWED", "true");
    vi.stubEnv("MVP_VERIFICATION_POLICY_VERSION", "ci-v1");
    vi.stubEnv("MVP_VERIFICATION_NOTICE", "Synthetic confirmation only");
    vi.stubEnv(
      "MVP_VERIFICATION_FIELDS_JSON",
      JSON.stringify([{ key: "reference", label: "Reference" }]),
    );
    vi.stubEnv("MVP_VERIFICATION_RETENTION_DAYS", "1");
    const first = await ownerClient.request<{ id: string }>(path, "POST", body);
    expect(cache).toBe("no-store");
    await expect(outsiderClient.request(path)).rejects.toMatchObject({
      status: 403,
    });
    expect(await ownerClient.request(path)).toMatchObject([
      { id: first.id, status: "SUBMITTED" },
    ]);
    expect(cache).toBe("no-store");
    expect(
      await ownerClient.request(`${path}/${first.id}/cancel`, "POST"),
    ).toEqual({ status: "CANCELLED" });

    const submitted = await ownerClient.request<{ id: string }>(
      path,
      "POST",
      body,
    );
    const decisionPath = `${path}/${submitted.id}/review`;
    const decision = { decision: "APPROVED", note: "Synthetic review" };
    await expect(
      ownerClient.request(decisionPath, "POST", decision),
    ).rejects.toMatchObject({ status: 403 });

    const conflictingMembership = await db.businessMember.create({
      data: {
        businessId: ownership.businessId,
        userId: reviewer.id,
        role: "BUSINESS_ADMIN",
      },
    });
    await expect(
      reviewerClient.request(decisionPath, "POST", decision),
    ).rejects.toMatchObject({ status: 403 });
    await db.businessMember.delete({ where: { id: conflictingMembership.id } });
    expect(
      await reviewerClient.request(decisionPath, "POST", decision),
    ).toMatchObject({ status: "APPROVED" });
    expect(
      await db.business.findUnique({ where: { id: business.id } }),
    ).toMatchObject({ isVerified: true });
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
