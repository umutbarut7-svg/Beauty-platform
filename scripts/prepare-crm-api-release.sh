#!/usr/bin/env bash
set -euo pipefail

api=orzell-crm-prepared-api
migrate=orzell-crm-prepared-migrate
net=orzell-crm-preparation
postgres=orzell-crm-preparation-postgres
server=orzell-crm-preparation-api
worker=orzell-crm-preparation-worker
crm_migration=20261128000000_crm_booking_identity
temp=$(mktemp -d)
cleanup() {
  docker rm -f "$server" "$worker" "$postgres" >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  rm -rf -- "$temp"
}
trap cleanup EXIT

test "$(git -C harness rev-parse HEAD)" = f27edd571537b2035b566029e8efe74dda30a7c2
mkdir -p application/infra release "$temp/prior"
cp -a harness/infra/preview application/infra/
cp -a application/apps/api/prisma/migrations/. "$temp/prior/"
test -f "$temp/prior/$crm_migration/migration.sql"
rm -- "$temp/prior/$crm_migration/migration.sql"
rmdir "$temp/prior/$crm_migration"
chmod 755 "$temp"

docker build -f application/infra/preview/Dockerfile --target api -t "$api" application
docker build -f application/infra/preview/Dockerfile --target migrate -t "$migrate" application
docker network create --internal "$net"
docker run -d --name "$postgres" --network "$net" --network-alias postgres \
  -e POSTGRES_DB=beauty_preview -e POSTGRES_USER=beauty \
  -e POSTGRES_PASSWORD=disposable-ci-only-password pgvector/pgvector:0.8.7-pg17-trixie
for attempt in {1..30}; do
  if docker exec "$postgres" pg_isready -U beauty -d beauty_preview; then break; fi
  test "$attempt" -lt 30
  sleep 2
done
env_fixture=(-e NODE_ENV=test -e PREVIEW_CI_FIXTURE=true -e DB_HOST=postgres \
  -e AWS_REGION=eu-north-1 -e STAGE33_MVP_ENABLED=false -e MVP_AI_ENABLED=false \
  -e MVP_B2B_ENABLED=false -e MVP_INVENTORY_ENABLED=false -e MVP_SEMANTIC_ENABLED=false \
  -e MVP_S3_ENABLED=false -e MVP_REDIS_ENABLED=false -e PORT=3001 \
  -e CORS_ORIGINS=https://fixture.example.test)

docker run --rm --network "$net" "${env_fixture[@]}" \
  -v "$temp/prior:/repo/apps/api/prisma/migrations:ro" "$migrate" migrate
docker exec -i "$postgres" psql -X -v ON_ERROR_STOP=1 -U beauty -d beauty_preview <<'SQL'
INSERT INTO "Business" (id, name, slug, "updatedAt")
VALUES ('crm-preflight', 'CRM fixture', 'crm-preflight', CURRENT_TIMESTAMP);
INSERT INTO "BusinessCustomer" (id, "businessId", "firstName", "lastName", "updatedAt")
VALUES ('crm-existing-profile', 'crm-preflight', 'Existing', 'Customer', CURRENT_TIMESTAMP);
SQL
docker exec "$postgres" pg_dump -U beauty -Fc beauty_preview > "$temp/before.dump"
docker run --rm --network "$net" "${env_fixture[@]}" "$migrate" migrate
docker run -d --name "$server" --network "$net" "${env_fixture[@]}" "$api" api
docker run -d --name "$worker" --network "$net" "${env_fixture[@]}" "$api" worker
for attempt in {1..45}; do
  if docker exec "$server" node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))'; then break; fi
  test "$attempt" -lt 45
  sleep 2
done
test "$(docker inspect --format '{{.State.Running}}' "$worker")" = true
for path in /businesses/crm-preflight/customers /businesses/crm-preflight/customers/crm-existing-profile/activity; do
  docker exec "$server" node -e 'fetch("http://127.0.0.1:3001"+process.argv[1]).then(r=>process.exit(r.status===401?0:1)).catch(()=>process.exit(1))' "$path"
done
docker exec "$postgres" createdb -U beauty crm_restore_check
docker exec -i "$postgres" pg_restore --exit-on-error -U beauty -d crm_restore_check < "$temp/before.dump"
fixture_count() {
  docker exec -i "$postgres" psql -XAqt -v ON_ERROR_STOP=1 -U beauty -d "$1" <<'SQL'
SELECT count(*) FROM "BusinessCustomer" WHERE id = 'crm-existing-profile';
SQL
}
test "$(fixture_count beauty_preview)" = 1
test "$(fixture_count crm_restore_check)" = 1
restored_columns=$(docker exec -i "$postgres" psql -XAqt -v ON_ERROR_STOP=1 -U beauty -d crm_restore_check <<'SQL'
SELECT count(*) FROM information_schema.columns
WHERE table_name = 'BusinessCustomer' AND column_name = 'bookingProfile';
SQL
)
test "$restored_columns" = 0

docker save "$api" "$migrate" | gzip -1 > release/images.tar.gz
test "$(stat -c %s release/images.tar.gz)" -le 1800000000
python3 - <<'PY'
import hashlib, json, pathlib, subprocess

def run(*args):
    return subprocess.check_output(args, text=True).strip()

archive = pathlib.Path("release/images.tar.gz")
with archive.open("rb") as content:
    digest = hashlib.file_digest(content, "sha256").hexdigest()
manifest = {
    "source": run("git", "-C", "application", "rev-parse", "HEAD"),
    "sourceTree": run("git", "-C", "application", "rev-parse", "HEAD^{tree}"),
    "images": {
        role: run("docker", "image", "inspect", "--format", "{{.Id}}", f"orzell-crm-prepared-{role}")
        for role in ("api", "migrate")
    },
    "sha256": digest,
    "bytes": archive.stat().st_size,
    "migration": "PASS",
    "isolatedRestore": "PASS",
    "liveDeployment": False,
}
pathlib.Path("release/manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(json.dumps(manifest))
PY
