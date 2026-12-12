import { randomUUID } from "node:crypto";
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

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
) {
  throw new Error(
    "Invoice handoff acceptance requires disposable CI PostgreSQL",
  );
}
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("prepares and reconciles tenant-scoped invoice handoffs over authenticated HTTP", async () => {
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  const timezone = "Europe/Istanbul";
  const issuedDay = DateTime.now().setZone(timezone).toISODate()!;
  const makeActor = (kind: string) =>
    db.user.create({
      data: {
        email: `invoice-${kind}-${key}@example.test`,
        role: "BUSINESS_OWNER",
        passwordHash,
      },
    });
  const [owner, reader, outsider, business, foreign] = await Promise.all([
    makeActor("owner"),
    makeActor("reader"),
    makeActor("outsider"),
    db.business.create({
      data: { name: "Invoice fixture", slug: "invoice-" + key, timezone },
    }),
    db.business.create({
      data: {
        name: "Foreign invoice fixture",
        slug: "invoice-foreign-" + key,
        timezone,
      },
    }),
  ]);
  await db.businessMember.createMany({
    data: [
      { businessId: business.id, userId: owner.id, role: "BUSINESS_OWNER" },
      { businessId: business.id, userId: reader.id, role: "MANAGER" },
      { businessId: foreign.id, userId: outsider.id, role: "BUSINESS_OWNER" },
    ],
  });
  const makeTicket = (businessId: string, actorId: string) =>
    db.appointmentTicket.create({
      data: {
        businessId,
        createdById: actorId,
        currency: "TRY",
        retailRequestId: randomUUID(),
        lines: {
          create: {
            position: 1,
            kind: "PRODUCT",
            referenceId: randomUUID(),
            label: "Synthetic salon product",
            quantity: 2,
            unitAmountMinor: 12500n,
          },
        },
      },
    });
  const [ticket, second, foreignTicket] = await Promise.all([
    makeTicket(business.id, owner.id),
    makeTicket(business.id, owner.id),
    makeTicket(foreign.id, outsider.id),
  ]);
  const ledgerCount = await db.financialLedgerEntry.count({
    where: { businessId: business.id },
  });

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
    const url = await app.getUrl();
    const manager = new MvpApiClient(url);
    const readOnly = new MvpApiClient(url);
    const otherTenant = new MvpApiClient(url);
    const anonymous = new MvpApiClient(url);
    await Promise.all([
      manager.signIn("login", owner.email, password),
      readOnly.signIn("login", reader.email, password),
      otherTenant.signIn("login", outsider.email, password),
    ]);

    const base = `/businesses/${business.id}/financial/invoice-handoffs`;
    const lookup = `${base}?ticketId=${ticket.id}`;
    const draftRequest = { ticketId: ticket.id };
    const report = (ticketId: string) => `${base}/${ticketId}/issued`;
    const reference = "ci-" + key;
    const entry = { reference, issuedDay, amountMinor: "25000" };

    await expect(anonymous.request(lookup)).rejects.toMatchObject({
      status: 401,
    });
    await expect(otherTenant.request(lookup)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      readOnly.request(base, "POST", draftRequest),
    ).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      manager.request(base, "POST", { ticketId: foreignTicket.id }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(manager.request(lookup)).resolves.toEqual({ handoff: null });
    await expect(
      manager.request(report(ticket.id), "POST", entry),
    ).rejects.toMatchObject({
      status: 404,
    });

    const drafts = await Promise.all([
      manager.request(base, "POST", draftRequest),
      manager.request(base, "POST", draftRequest),
    ]);
    expect(drafts[0]).toEqual(drafts[1]);
    expect(drafts[0]).toMatchObject({
      ticketId: ticket.id,
      currency: "TRY",
      totalMinor: "25000",
      lines: [
        { title: "Synthetic salon product", quantity: 2, unitMinor: "12500" },
      ],
      external: null,
      reconciliation: "PENDING",
      saleChanged: false,
    });
    await expect(readOnly.request(lookup)).resolves.toEqual({
      handoff: drafts[0],
    });
    await expect(
      readOnly.request(report(ticket.id), "POST", entry),
    ).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      manager.request(report(ticket.id), "POST", {
        ...entry,
        issuedDay: "2026-02-30",
      }),
    ).rejects.toMatchObject({ status: 400 });
    const reports = await Promise.all([
      manager.request(report(ticket.id), "POST", entry),
      manager.request(report(ticket.id), "POST", {
        ...entry,
        reference: reference.toUpperCase(),
      }),
    ]);
    expect(reports[0]).toEqual(reports[1]);
    expect(reports[0]).toMatchObject({
      external: { ...entry, reference: reference.toUpperCase() },
      reconciliation: "MATCHED",
      saleChanged: false,
    });
    await expect(
      manager.request(report(ticket.id), "POST", {
        ...entry,
        amountMinor: "24999",
      }),
    ).rejects.toMatchObject({ status: 409 });

    await manager.request(base, "POST", { ticketId: second.id });
    await expect(
      manager.request(report(second.id), "POST", entry),
    ).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      manager.request(report(second.id), "POST", {
        ...entry,
        reference: "other-" + key,
        amountMinor: "26000",
      }),
    ).resolves.toMatchObject({
      reconciliation: "DIFFERENT",
      saleChanged: false,
    });

    await db.ticketLineReturn.create({
      data: {
        businessId: business.id,
        ticketId: ticket.id,
        position: 1,
        quantity: 1,
        restocked: false,
        requestId: randomUUID(),
        requestHash: "0".repeat(64),
        actorId: owner.id,
      },
    });
    await expect(manager.request(lookup)).resolves.toMatchObject({
      handoff: {
        totalMinor: "25000",
        lines: [{ quantity: 2 }],
        reconciliation: "DIFFERENT",
        saleChanged: true,
      },
    });
    expect(
      await db.financialLedgerEntry.count({
        where: { businessId: business.id },
      }),
    ).toBe(ledgerCount);
    const audits = await db.auditLog.findMany({
      where: {
        businessId: business.id,
        resourceId: ticket.id,
        action: { startsWith: "financial.invoice_handoff." },
      },
      select: { action: true, actorId: true },
      orderBy: { action: "asc" },
    });
    expect(audits).toEqual([
      {
        action: "financial.invoice_handoff.external_recorded",
        actorId: owner.id,
      },
      { action: "financial.invoice_handoff.prepared", actorId: owner.id },
    ]);
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}, 60000);
