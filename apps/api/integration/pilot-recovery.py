"""Disposable synthetic CI databases only. Never accept a URL or archive argument."""
import os
import re
import runpy
import subprocess
import sys
from pathlib import Path

API = Path(__file__).resolve().parents[1]
OPS = API.parents[1] / "infra/operations"
BASE = "beauty_platform_ci"
URL = "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public"


def require(ok, label):
    if not ok:
        raise RuntimeError(label)


def pg(tool, *args, data=b"", reject=False):
    p = subprocess.run(
        ["/usr/lib/postgresql/17/bin/" + tool, "-h", "localhost", "-p", "5432",
         "-U", "postgres", "-w", *args],
        input=data, capture_output=True, timeout=35,
        env={"PGPASSWORD": "postgres", "LC_ALL": "C", "PGCONNECT_TIMEOUT": "4"})
    if reject:
        require(p.returncode != 0, "damaged archive accepted")
    elif p.returncode:
        # No rows, credentials, dump contents or SQL in logs.
        raise RuntimeError(tool + " failed: " + p.stderr.decode(errors="replace").splitlines()[0][:140])
    return p.stdout


def sql(db, query):
    return pg("psql", "-XqAt", "-v", "ON_ERROR_STOP=1", "-d", db,
              data=query.encode()).decode().strip()


def migrations(db):
    expected = sorted(p.parent.name for p in (API / "prisma/migrations").glob("*/migration.sql"))
    rows = sql(db, "SELECT migration_name FROM public._prisma_migrations "
               "WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;")
    require(len(expected) >= 106 and sorted(rows.splitlines()) == expected, "migration mismatch")
    return len(expected)


def fingerprint(db):
    tables = sql(db, "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1;").splitlines()
    require(tables and all(re.fullmatch("[a-zA-Z_][a-zA-Z_0-9]*", t) for t in tables), "catalog")
    return sql(db, "BEGIN READ ONLY; SET LOCAL search_path=pg_catalog;\n" + "".join(
        f"""SELECT '{t}',count(*),encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h COLLATE "C"),''),'UTF8')),'hex')
          FROM (SELECT encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') h FROM public."{t}" r) x;
        """ for t in tables) + "COMMIT;")


def verify(src, dst):
    n = migrations(src)
    ledger = runpy.run_path(str(OPS / "restore-backup-isolated.py"))["LEDGER_CHECK"]
    before = sql(src, ledger)
    require(before and "absent" not in before, "missing ledger")
    snapshot = fingerprint(src)
    dump = pg("pg_dump", "-Fc", "-d", src)
    options = ("--no-owner", "--no-privileges", "--single-transaction", "-d", dst)
    pg("pg_restore", *options, data=dump[:10], reject=True)
    pg("pg_restore", *options, data=dump)
    require(migrations(dst) == n and fingerprint(dst) == snapshot, "restored rows differ")
    for name, width in (("checkout", 4), ("materials", 3), ("pilot", 6)):
        query = (OPS / f"recovery-{name}-check.sql").read_text()
        result = sql(dst, "BEGIN READ ONLY;\n" + query + "\nCOMMIT;")
        require(result == "|".join(["t"] * width), name + " checks: " + result)
    for table, mutation, index in [
        ("RefundRecord", 'DELETE FROM pg_temp."RefundRecord"', 3),
        ("StaffEarning", 'UPDATE pg_temp."StaffEarning" SET "amountMinor"="amountMinor"+1', 1),
        ("Appointment", """UPDATE pg_temp."Appointment" SET "businessId"='wrong'""", 0),
        ("FinancialLedgerEntry", 'INSERT INTO pg_temp."FinancialLedgerEntry" SELECT * FROM public."FinancialLedgerEntry" LIMIT 1', 2),
        ("B2BQuoteRequest", 'UPDATE pg_temp."B2BQuoteRequest" SET "receivedQuantity"=0', 4),
    ]:
        probe = (OPS / "recovery-pilot-check.sql").read_text().replace(f'public."{table}"', f'pg_temp."{table}"')
        result = sql(dst, f'BEGIN; CREATE TEMP TABLE "{table}" AS SELECT * FROM public."{table}";'
                     + mutation + ";\n" + probe + "\nROLLBACK;")
        require(result.split("|")[index] == "f", "undetected corruption: " + table)
    sql(dst, f"""SET orzell.restore_quarantine='confirmed-offline';
        SET orzell.auth_quarantine='confirmed-offline-reset';
        SET orzell.restore_database='{dst}';
        """ + (OPS / "quarantine-recovery-access.sql").read_text())
    require(sql(dst, (OPS / "recovery-quarantine-check.sql").read_text()) == "t", "quarantine")
    dispatch = sql(dst, (OPS / "recovery-dispatch-check.sql").read_text())
    require(dispatch == "t|t|t|t|t|t|t", "pending dispatch: " + dispatch)
    require(sql(dst, ledger) == before, "ledger mismatch after quarantine")
    print(f"Synthetic restore: {n} migrations, {len(snapshot.splitlines())} tables, 6 negative probes passed")


def main(action, src):
    require(os.getenv("GITHUB_ACTIONS") == "true" and os.getenv("RUNNER_ENVIRONMENT") == "github-hosted"
            and os.getenv("DATABASE_URL") == os.getenv("STAGE32_TEST_DATABASE_URL") == URL
            and re.fullmatch("pilot_[a-f0-9]{32}", src), "disposable hosted CI required")
    require(sql(BASE, "SHOW data_directory;") == os.environ["RUNNER_TEMP"] + "/orzell-stage32-pg/data", "cluster")
    if action == "cleanup":
        pg("dropdb", "--force", src)
        return
    require(action in ("prepare", "verify"), "unexpected action")
    dst = src if action == "prepare" else src + "_restored"
    pg("createdb", "-T", "template0", dst)
    keep = False
    try:
        if action == "verify":
            verify(src, dst)
        else:
            # Only DDL and migration metadata from CI. No other suites' rows.
            for flags in [("--schema-only",), ("--data-only", "-t", "public._prisma_migrations")]:
                dump = pg("pg_dump", "-Fc", *flags, "-d", BASE)
                pg("pg_restore", "--no-owner", "--no-privileges", "--single-transaction", "-d", dst, data=dump)
            migrations(dst)
            keep = True
    finally:
        if not keep:
            pg("dropdb", "--force", dst)


if __name__ == "__main__":
    main(*sys.argv[1:])
