import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";
import type { PrismaService } from "../src/database/prisma.service.js";
import { PublicApiRateLimitService } from "../src/public-api/public-api-rate-limit.service.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
  "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public"
) {
  throw new Error(
    "Public API quota tests require the isolated Stage 32 database",
  );
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("persists public API quota consumption in PostgreSQL", async () => {
  const id = randomUUID();
  const user = await db.user.create({
    data: { email: `${id}@example.test`, passwordHash: "ci-only" },
  });
  const business = await db.business.create({
    data: { name: "Public API quota", slug: id },
  });
  const application = await db.aPIApplication.create({
    data: { businessId: business.id, name: "CI app", createdBy: user.id },
  });
  const client = await db.aPIClient.create({
    data: { applicationId: application.id, name: "CI client" },
  });
  const quota = new PublicApiRateLimitService(db as unknown as PrismaService);
  await expect(
    quota.consume(
      {
        applicationId: application.id,
        clientId: client.id,
        credentialId: "synthetic-ci-credential",
        businessId: business.id,
        userId: user.id,
        scopes: ["business.read"],
      },
      "GET /business",
    ),
  ).resolves.toMatchObject({ limit: 120, remaining: 119 });
  expect(
    await db.aPIRateLimitBucket.findMany({
      where: { clientId: client.id, businessId: business.id },
      orderBy: { operation: "asc" },
      select: { operation: true, count: true },
    }),
  ).toEqual([
    { operation: "ALL", count: 1 },
    { operation: "GET /business", count: 1 },
  ]);
});
