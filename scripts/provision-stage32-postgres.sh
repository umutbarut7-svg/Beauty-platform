#!/usr/bin/env bash
set -euo pipefail
# Dedicated GitHub-hosted Ubuntu 24.04 runner only. Never run against production.
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted || "${RUNNER_OS:-}" != Linux ]]; then
  echo "Refusing to provision PostgreSQL outside its disposable CI runner." >&2
  exit 64
fi
. /etc/os-release
if [[ "$ID" != ubuntu || "$VERSION_ID" != 24.04 ]]; then
  echo "Stage 32 requires Ubuntu 24.04." >&2
  exit 64
fi

# Authenticate both PGDG repositories using the official, pinned signing key.
# The archive retains the tested vector version after a newer release replaces it.
root="${RUNNER_TEMP:?}/orzell-stage32-pg"
umask 077
mkdir "$root"
key="$root/pgdg.asc"
curl --fail --silent --show-error --location --retry 3 \
  https://www.postgresql.org/media/keys/ACCC4CF8.asc -o "$key"
fingerprint="$(gpg --batch --show-keys --with-colons "$key" | awk -F: '$1 == "pub" { pub++ } $1 == "fpr" && !first++ { print $10 } END { if (pub != 1) exit 1 }')"
[[ "$fingerprint" == B97B0AFCAA1A47F044F244A07FCC7D46ACCC4CF8 ]]
sudo install -m 0644 "$key" /usr/share/keyrings/orzell-stage32-pgdg.asc
printf '%s\n' \
  'deb [signed-by=/usr/share/keyrings/orzell-stage32-pgdg.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main' \
  'deb [signed-by=/usr/share/keyrings/orzell-stage32-pgdg.asc] https://apt-archive.postgresql.org/pub/repos/apt noble-pgdg-archive main' \
  | sudo tee /etc/apt/sources.list.d/orzell-stage32-pgdg.list >/dev/null
sudo apt-get -o Acquire::Retries=3 update
sudo apt-get -o Acquire::Retries=3 install -y --no-install-recommends \
  postgresql-17 postgresql-client-17 'postgresql-17-pgvector=0.8.7-2.pgdg24.04+1'

# Packages may start a default cluster. Do not use it: CI needs a fresh,
# authenticated, loopback-only cluster with the same database and role as before.
sudo systemctl stop postgresql
bin=/usr/lib/postgresql/17/bin
mkdir "$root/socket"
printf '%s\n' postgres > "$root/password"
"$bin/initdb" -D "$root/data" --username=postgres --pwfile="$root/password" \
  --auth-local=scram-sha-256 --auth-host=scram-sha-256 \
  --encoding=UTF8 --locale=en_US.UTF-8
rm "$root/password"
"$bin/pg_ctl" -D "$root/data" -l "$root/postgres.log" \
  -o "-h localhost -p 5432 -k $root/socket" -w start

# These credentials are solely for the ephemeral cluster; existing gate URLs
# remain unchanged. Test the actual server and default extension, not just dpkg.
export PGPASSWORD=postgres
"$bin/createdb" -h localhost -p 5432 -U postgres beauty_platform_ci
"$bin/psql" -X -h localhost -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
CREATE EXTENSION vector;
DO $check$
BEGIN
  IF current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999
    OR (SELECT extversion FROM pg_extension WHERE extname = 'vector') IS DISTINCT FROM '0.8.7'
    OR ('[1,2]'::vector <-> '[1,2]'::vector) <> 0
  THEN
    RAISE EXCEPTION 'Stage 32 PostgreSQL/pgvector version or capability mismatch';
  END IF;
END
$check$;
ROLLBACK;
SQL
