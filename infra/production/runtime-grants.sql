BEGIN;

DO $runtime$
DECLARE
  object record;
BEGIN
  IF current_database() <> 'orzell' OR current_user <> 'orzell_migrate' THEN
    RAISE EXCEPTION 'Apply runtime grants as the dedicated migration role';
  END IF;

  FOR object IN
    SELECT n.nspname, c.relname, c.relkind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)
      AND c.relkind IN ('r', 'p', 'v', 'm', 'S')
  LOOP
    IF object.relname = '_prisma_migrations' THEN
      EXECUTE 'REVOKE ALL ON TABLE public._prisma_migrations FROM orzell_app';
    ELSIF object.relkind = 'S' THEN
      EXECUTE format('GRANT USAGE, SELECT ON SEQUENCE %I.%I TO orzell_app', object.nspname, object.relname);
    ELSIF object.relkind IN ('v', 'm') THEN
      -- Views are not granted implicitly; review their tenant security separately.
      CONTINUE;
    ELSE
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE %I.%I TO orzell_app', object.nspname, object.relname);
    END IF;
  END LOOP;
END
$runtime$;

COMMIT;
