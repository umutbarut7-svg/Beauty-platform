import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
)
  throw new Error("Dispatch check requires disposable CI PostgreSQL");

const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());

it("checks current recovery dispatch risks without reading credentials or mutating tenant rows", async () => {
  const sql = readFileSync(
    resolve(
      process.cwd(),
      "../../infra/operations/recovery-dispatch-check.sql",
    ),
    "utf8",
  );
  const clean = {
    connections_empty: true,
    attempts_empty: true,
    providers_disabled: true,
    notifications_idle: true,
    deliveries_idle: true,
    outbox_idle: true,
    jobs_idle: true,
  };
  await db.$transaction(async (tx) => {
    // Compile against every real table on this candidate, irrespective of data from other tests.
    const rows = await tx.$queryRawUnsafe<Record<string, boolean>[]>(sql);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(Object.keys(clean).sort());
    // Use temporary projections with the real column and enum types. No production values.
    const cases = [
      ["ProviderConnection", "1 AS marker", "1", "connections_empty"],
      ["ConnectorOAuthAttempt", "1 AS marker", "1", "attempts_empty"],
      [
        "NotificationProviderConfig",
        'enabled, "secretReference"',
        "false, 'fixture'",
        "providers_disabled",
      ],
      ["Notification", "status", "'SCHEDULED'", "notifications_idle"],
      ["NotificationDelivery", "status", "'PENDING'", "deliveries_idle"],
      ["CommunicationOutbox", "status", "'PROCESSING'", "outbox_idle"],
      ["BackgroundJob", "status", "'RETRYING'", "jobs_idle"],
    ] as const;
    for (const [table, projection] of cases) {
      await tx.$executeRawUnsafe(
        `CREATE TEMP TABLE "${table}" ON COMMIT DROP AS SELECT ${projection} FROM public."${table}" WITH NO DATA`,
      );
    }
    const check = () =>
      tx.$queryRawUnsafe(sql.replaceAll('public."', 'pg_temp."'));
    await tx.$executeRawUnsafe(
      `INSERT INTO pg_temp."Notification" VALUES ('DELIVERED')`,
    );
    await tx.$executeRawUnsafe(
      `INSERT INTO pg_temp."BackgroundJob" VALUES ('SUCCEEDED')`,
    );
    expect(await check()).toEqual([clean]);
    for (const [table, , value, flag] of cases) {
      await tx.$executeRawUnsafe(
        `INSERT INTO pg_temp."${table}" VALUES (${value})`,
      );
      expect(await check()).toEqual([{ ...clean, [flag]: false }]);
      await tx.$executeRawUnsafe(`TRUNCATE pg_temp."${table}"`);
    }
  });
});
