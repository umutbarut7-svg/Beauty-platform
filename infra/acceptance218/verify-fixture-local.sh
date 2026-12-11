#!/bin/bash
# Run on a trusted Docker-capable local/CI host. No AWS, no Apple credentials.
set -euo pipefail
umask 077
test "${1:-}" != "" || { echo "Usage: $0 <already-built exact application image>"; exit 2; }
HARNESS=$(cd "$(dirname "$0")" && pwd)
IMAGE=$(docker image inspect "$1" --format '{{.Id}}')
CANDIDATE=aa98097a0b7d6fbee2fe79a0a58d25e13be7e0a4
test "$(docker image inspect "$IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$CANDIDATE"
DIR=$(mktemp -d)
NET="orzell-fixture-$(openssl rand -hex 8)"
DB="$NET-db"
API="$NET-api"
cleanup() { docker rm -f "$API" "$DB" >/dev/null 2>&1 || true; docker network rm "$NET" >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
docker image inspect pgvector/pgvector:0.8.7-pg17-trixie >/dev/null
awk '/^cat > fixture.cjs <<.NODE.$/{p=1;next} p && /^NODE$/{exit} p{print}' "$(dirname "$0")/bootstrap.sh" > "$DIR/fixture.cjs"
test -s "$DIR/fixture.cjs"
node --check "$DIR/fixture.cjs"
pw=$(openssl rand -hex 32)
printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_USER=acceptance218\nPOSTGRES_DB=acceptance218\n' "$pw" > "$DIR/db.env"
{
  printf 'DATABASE_URL=postgresql://acceptance218:%s@db:5432/acceptance218?schema=public\n' "$pw"
  printf 'JWT_ACCESS_SECRET=%s\nJWT_REFRESH_SECRET=%s\n' "$(openssl rand -hex 48)" "$(openssl rand -hex 48)"
  printf 'WEBHOOK_ENCRYPTION_KEY=%s\nPUSH_TOKEN_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" "$(openssl rand -base64 32)"
  sed -n "/^NODE_ENV=production$/,/^ENV$/p" "$(dirname "$0")/bootstrap.sh" | sed '$d'
} > "$DIR/api.env"
unset pw
printf 'FIXTURE_PASSWORD=%s\n' "$(openssl rand -hex 24)" > "$DIR/fixture.env"
docker network create --internal "$NET" >/dev/null
docker run -d --name "$DB" --network "$NET" --network-alias db --env-file "$DIR/db.env" pgvector/pgvector:0.8.7-pg17-trixie >/dev/null
for n in $(seq 1 60); do docker exec "$DB" pg_isready -h 127.0.0.1 -U acceptance218 -d acceptance218 >/dev/null 2>&1 && break; sleep 1; done
docker exec "$DB" pg_isready -h 127.0.0.1 -U acceptance218 -d acceptance218 >/dev/null
docker run --rm --network "$NET" --env-file "$DIR/api.env" "$IMAGE" pnpm --filter @beauty-platform/api prisma:migrate
start_api() {
docker run -d --name "$API" --network "$NET" --network-alias api --env-file "$DIR/api.env" -w /repo/apps/api "$IMAGE" node dist/main.js >/dev/null
for n in $(seq 1 60); do docker exec "$API" node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))' >/dev/null 2>&1 && break; sleep 1; done
docker exec "$API" node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))'
}
start_api
docker run --rm --network "$NET" --env-file "$DIR/api.env" --env-file "$DIR/fixture.env" --env "CANDIDATE=$CANDIDATE" --env VERIFY_LEGACY_STAFF_CREATE=true --mount "type=bind,src=$DIR/fixture.cjs,dst=/repo/apps/api/fixture.cjs,readonly" -w /repo/apps/api "$IMAGE" node fixture.cjs > "$DIR/proof.json"
# Match only known Prisma diagnostics; never print raw API logs or fixture data.
docker logs "$API" >"$DIR/api.log" 2>&1
grep -q PrismaClientValidationError "$DIR/api.log"
if grep -qE 'Unknown argument .?(businessId|locationId)' "$DIR/api.log"; then
  echo FIXTURE_LEGACY_STAFF_CREATE_CAUSE=INVALID_NESTED_STAFF_LOCATION_ARGUMENT
elif grep -qE 'Argument .?location.? is missing' "$DIR/api.log"; then
  echo FIXTURE_LEGACY_STAFF_CREATE_CAUSE=MISSING_NESTED_LOCATION_RELATION
else
  echo FIXTURE_LEGACY_STAFF_CREATE_CAUSE=PRISMA_VALIDATION_UNCLASSIFIED >&2
  exit 1
fi
# Mirror the AWS handoff, restarting the API with only the fixture public signer.
node - "$DIR/proof.json" "$CANDIDATE" <<'NODE' >> "$DIR/api.env"
const p = require(process.argv[2]);
if (p.candidate !== process.argv[3] || p.database !== "synthetic-only" ||
    !/^[a-z0-9-]+$/i.test(p.businessId) || p.signerId !== "acceptance218-fixture" ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(p.publicKey)) process.exit(1);
console.log("ORZELL_SIGNED_TENDER_ENABLED=true");
console.log("ORZELL_SIGNED_TENDER_BUSINESS_ID=" + p.businessId);
console.log("ORZELL_SIGNED_TENDER_SIGNER_ID=" + p.signerId);
console.log("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64=" + p.publicKey);
NODE
docker rm -f "$API" >/dev/null
start_api
docker run --rm --network "$NET" --env-file "$DIR/api.env" --env-file "$DIR/fixture.env" \
  --env "CANDIDATE=$CANDIDATE" --mount "type=bind,src=$DIR/proof.json,dst=/tmp/proof.json,readonly" \
  --mount "type=bind,src=$HARNESS/verify-fixture-result.cjs,dst=/repo/apps/api/verify-fixture-result.cjs,readonly" \
  -w /repo/apps/api "$IMAGE" node verify-fixture-result.cjs
echo FIXTURE_INTEGRATION_PASS
