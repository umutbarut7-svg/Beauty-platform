import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
)
  throw new Error("Recovery checks require disposable CI PostgreSQL");

it("detects a one-kuruş edit and duplicate rows through the restore ledger SQL", () => {
  const check = execFileSync(
    "python3",
    [
      "-B",
      "-c",
      "import runpy; print(runpy.run_path('restore-backup-isolated.py')['LEDGER_CHECK'])",
    ],
    { cwd: resolve(process.cwd(), "../../infra/operations"), encoding: "utf8" },
  );
  // Read the migrated tables once. All mutations below target session-local
  // fixtures. Missing historical tables exercise the legacy schema path.
  const probe = check.replaceAll('public."', 'pg_temp."');
  const input = [
    check,
    'CREATE TEMP TABLE "CashShift" ("openingMinor" bigint);',
    'INSERT INTO pg_temp."CashShift" VALUES (10000), (20000);',
    probe,
    'UPDATE pg_temp."CashShift" SET "openingMinor" = 10001 WHERE "openingMinor" = 10000;',
    probe,
    'INSERT INTO pg_temp."CashShift" VALUES (10001);',
    probe,
    'TRUNCATE pg_temp."CashShift";',
    'INSERT INTO pg_temp."CashShift" VALUES (20000), (10000);',
    probe,
  ].join("\n");
  const result = execFileSync(
    "psql",
    [
      "-X",
      "-qAt",
      "-w",
      "-v",
      "ON_ERROR_STOP=1",
      "-h",
      "localhost",
      "-p",
      "5432",
      "-U",
      "postgres",
      "-d",
      "beauty_platform_ci",
    ],
    {
      input,
      encoding: "utf8",
      timeout: 10000,
      env: { PATH: process.env.PATH, PGPASSWORD: "postgres" },
    },
  )
    .trim()
    .split("\n");
  const size = result.length / 5;
  expect(Number.isInteger(size)).toBe(true);
  expect(size).toBeGreaterThanOrEqual(18);
  for (const line of result.slice(0, size))
    expect(line).toMatch(/^[A-Za-z]+\|\d+\|[a-f0-9]{64}$/);
  const temp = result.slice(size);
  expect(temp.filter((line) => line.endsWith("|absent"))).toHaveLength(
    4 * (size - 1),
  );
  const shifts = temp.filter((line) => line.startsWith("CashShift|"));
  expect(shifts).toHaveLength(4);
  expect(shifts.map((line) => line.split("|")[1])).toEqual([
    "2",
    "2",
    "3",
    "2",
  ]);
  expect(shifts[0]).not.toEqual(shifts[1]);
  expect(shifts[1]?.split("|")[2]).not.toEqual(shifts[2]?.split("|")[2]);
  expect(shifts[3]).toEqual(shifts[0]);
}, 15000);
