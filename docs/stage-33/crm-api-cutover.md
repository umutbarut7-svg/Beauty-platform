# CRM API pilot cutover

Production activation requires explicit approval. The preparation workflow builds
the API and migration images from a reviewed tree and runs them with disposable
PostgreSQL. It does not use production credentials or publish containers.
Verify the archive SHA-256, image IDs and source tree in its manifest before
loading the images. Retain the already installed pilot API and worker image and
configuration for the rollback window. The previous pilot manifest records
source `dd1015508c309aa637e8dadc4fa92d691f68f504` and API image
`sha256:cdf870de3a8dd84c6fe0d0d93290c0c21b56ed3dbc2dffa214d39b638f4e3e69`.
Verify the actual running image at change time. Keep the web and admin images
on their existing versions during this API cutover.

## Before reopening writes

1. Confirm the expected schema migration ledger, managed backup health, usable
   recovery key and free space. Record the current API and worker image IDs.
2. Close API ingress to writes, stop workers and drain all other database writers.
   Keep the write fence through acceptance or rollback. Capture an encrypted
   pre-migration backup using the existing managed backup procedure. Restore
   it to an isolated database and verify the migration ledger and baseline CRM
   and appointment counts. Record backup integrity without exporting CRM data.
3. Run the prepared migration image once. Verify that the migration is applied,
   the business/customer/appointment row counts are preserved where expected,
   all pre-existing non-null appointment links are unchanged, and no orphaned or
   cross-tenant links were introduced. Compare counts for new CRM profiles and
   newly linked appointments against the preflight read-only counts.
4. Start the new API and worker with the existing runtime configuration. Verify
   readiness and worker health, authenticate against the isolated acceptance
   accounts, confirm legacy and new CRM responses and tenant/finance scope,
   then reopen writes only when the operator accepts the change.

## Rollback decision

Before reopening writes, restore the verified pre-migration backup to a
separate database and switch the prior API and worker to it. Keep the failed
database isolated for investigation and verify readiness and the original CRM
counts before reopening. The earlier Prisma client requires non-null CRM names.
Switching its container back onto the migrated database is unsafe.

After writes have reopened, keep the migrated database and its new writes.
Fence further writes if needed and use a forward fix or an independently
verified recovery that preserves and reconciles post-cutover writes. Never
restore the pre-cutover snapshot over the active database.
