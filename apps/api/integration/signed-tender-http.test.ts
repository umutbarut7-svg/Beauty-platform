import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import { MvpApiClient } from "@beauty-platform/types";
import { hash } from "bcryptjs";
import { DateTime } from "luxon";
import { afterAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";
import {
  canonicalTenderEvidence,
  type SignedTenderEvidence,
} from "../src/monetization/signed-tender-evidence.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error("Signed tender acceptance requires disposable CI PostgreSQL");
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("verifies tenant-bound signed POS and bank totals through the full authenticated API", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const owner = await db.user.create({
    data: {
      email: "signed-tender-owner-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const outsider = await db.user.create({
    data: {
      email: "signed-tender-other-" + key + "@example.test",
      role: "BUSINESS_OWNER",
      passwordHash,
    },
  });
  const timezone = "Europe/Istanbul";
  const today = DateTime.now().setZone(timezone).startOf("day");
  const date = (daysAgo: number) =>
    today.minus({ days: daysAgo }).plus({ hours: 12 }).toJSDate();
  const business = await db.business.create({
    data: {
      name: "Synthetic tender salon",
      slug: "signed-tender-" + key,
      timezone,
      createdAt: date(90),
    },
  });
  const other = await db.business.create({
    data: {
      name: "Synthetic other salon",
      slug: "signed-tender-other-" + key,
      timezone,
      createdAt: date(90),
    },
  });
  await db.businessMember.createMany({
    data: [
      { businessId: business.id, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: other.id, userId: outsider.id, role: "BUSINESS_OWNER" },
    ],
  });
  const entries = [
    [business.id, 1, "POS", "CHARGE", 10000n],
    [business.id, 1, "POS", "REFUND", 1500n],
    [business.id, 1, "BANK_TRANSFER", "CHARGE", 9000n],
    [business.id, 1, "BANK_TRANSFER", "REFUND", 1000n],
    [business.id, 2, "POS", "CHARGE", 99999n],
    [other.id, 1, "POS", "CHARGE", 99999n],
  ] as const;
  await db.financialLedgerEntry.createMany({
    data: entries.map(
      ([businessId, day, tenderMethod, type, amountMinor], index) => ({
        businessId,
        currency: "TRY",
        tenderMethod,
        type,
        amountMinor,
        createdAt: date(day),
        sourceType: "CI_TENDER",
        sourceId: key + "-" + index,
        idempotencyKey: key + "-" + index,
        reason: "Synthetic statement evidence",
      }),
    ),
  });

  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const publicDer = publicKey
    .export({ format: "der", type: "spki" })
    .toString("base64");
  vi.stubEnv("ORZELL_SIGNED_TENDER_ENABLED", "true");
  vi.stubEnv("ORZELL_SIGNED_TENDER_BUSINESS_ID", business.id);
  vi.stubEnv("ORZELL_SIGNED_TENDER_SIGNER_ID", "ci-signer");
  vi.stubEnv("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64", "invalid");
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("AI_MAX_ESTIMATED_COST_MICROS", "0");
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
    const manager = new MvpApiClient(base);
    const foreign = new MvpApiClient(base);
    const anonymous = new MvpApiClient(base);
    await manager.signIn("login", owner.email, password);
    await foreign.signIn("login", outsider.email, password);
    const path = "/businesses/" + business.id + "/financial/signed-tender";
    expect(await manager.request(path)).toMatchObject({ enabled: false });
    vi.stubEnv("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64", publicDer);
    expect(await manager.request(path)).toMatchObject({ enabled: true });
    const day = today.minus({ days: 1 });
    const dayString = day.toISODate();
    if (!dayString) throw new Error("Missing fixture day");
    const proof = (changes: Partial<SignedTenderEvidence> = {}) => {
      const e: SignedTenderEvidence = {
        version: "ORZELL_TENDER_TOTALS_V1",
        evidenceId: randomUUID(),
        signerId: "ci-signer",
        businessId: business.id,
        method: "POS",
        currency: "TRY",
        start: day.toJSDate().toISOString(),
        end: today.toJSDate().toISOString(),
        issuedAt: today.toJSDate().toISOString(),
        coverage: "COMPLETE",
        basis: "GROSS_TRANSACTIONS",
        collectedMinor: "10000",
        refundedMinor: "1500",
        signature: "",
        ...changes,
      };
      e.signature = sign(null, canonicalTenderEvidence(e), privateKey).toString(
        "base64url",
      );
      return e;
    };
    const compare = (evidence: SignedTenderEvidence) =>
      manager.request(path + "/compare", "POST", {
        day: dayString,
        method: evidence.method,
        evidence,
      });
    const original = proof();
    await expect(
      foreign.request(path + "/compare", "POST", {
        day: dayString,
        method: "POS",
        evidence: original,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(anonymous.request(path)).rejects.toMatchObject({
      status: 401,
    });
    const count = await db.financialLedgerEntry.count({
      where: { businessId: business.id },
    });
    expect(await compare(original)).toMatchObject({
      status: "TOTALS_MATCH",
      ledgerCollectedMinor: "10000",
      ledgerRefundedMinor: "1500",
      netVarianceMinor: "0",
      provenance: "CONFIGURED_SIGNER_SIGNATURE_VERIFIED",
      transactionLevelVerified: false,
      persisted: false,
    });
    expect(
      await compare(
        proof({
          method: "BANK_TRANSFER",
          collectedMinor: "9000",
          refundedMinor: "1000",
        }),
      ),
    ).toMatchObject({ status: "TOTALS_MATCH", netVarianceMinor: "0" });
    expect(
      await compare(proof({ collectedMinor: "9900", refundedMinor: "1400" })),
    ).toMatchObject({
      status: "REVIEW_REQUIRED",
      collectionVarianceMinor: "-100",
      refundVarianceMinor: "-100",
      netVarianceMinor: "0",
    });
    expect(await compare(proof({ coverage: "PARTIAL" }))).toMatchObject({
      status: "INSUFFICIENT_EVIDENCE",
      netVarianceMinor: null,
    });
    await expect(
      compare({ ...original, collectedMinor: "10001" }),
    ).rejects.toMatchObject({ status: 400 });
    vi.stubEnv("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64", "invalid");
    await expect(compare(original)).rejects.toMatchObject({ status: 503 });
    expect(
      await db.financialLedgerEntry.count({ where: { businessId: business.id } }),
    ).toBe(count);
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
