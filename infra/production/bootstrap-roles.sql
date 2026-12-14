BEGIN;
SELECT pg_advisory_xact_lock(630106363);

DO $bootstrap$
BEGIN
  IF current_database() <> 'orzell' OR current_user <> 'orzell_admin' THEN
    RAISE EXCEPTION 'Run in the dedicated orzell database as the bootstrap owner';
  END IF;

  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'orzell_migrate') THEN
    CREATE ROLE orzell_migrate NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'orzell_app') THEN
    CREATE ROLE orzell_app NOLOGIN NOINHERIT;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_roles r
    WHERE r.rolname IN ('orzell_migrate', 'orzell_app')
      AND (
        r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
        OR r.rolbypassrls OR r.rolinherit
        OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
      )
  ) THEN
    RAISE EXCEPTION 'Production application and migration roles must be unprivileged';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
      AND NOT EXISTS (
        SELECT 1 FROM pg_depend d
        WHERE d.classid = 'pg_class'::regclass AND d.objid = c.oid AND d.deptype = 'e'
      )
      AND pg_get_userbyid(c.relowner) <> 'orzell_migrate'
  ) THEN
    RAISE EXCEPTION 'Existing public objects require an explicit ownership migration';
  END IF;
END
$bootstrap$;

-- Provision the extensions required by the checked-in migrations as the
-- bootstrap owner. The migration role only creates objects in public.
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;

DO $extensions$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname IN ('btree_gist', 'vector') AND n.nspname <> 'public'
  ) THEN
    RAISE EXCEPTION 'Required production extensions must be installed in public';
  END IF;
END
$extensions$;

REVOKE CONNECT, TEMPORARY ON DATABASE orzell FROM PUBLIC;
REVOKE CREATE, USAGE ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE orzell TO orzell_app, orzell_migrate;
GRANT USAGE ON SCHEMA public TO orzell_app;
GRANT USAGE, CREATE ON SCHEMA public TO orzell_migrate;

COMMIT;
