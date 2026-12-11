#!/bin/bash
readonly CANDIDATE=aa98097a0b7d6fbee2fe79a0a58d25e13be7e0a4
set -euo pipefail
umask 077
root=/opt/orzell-acceptance-218
mkdir -p "$root"
cd "$root"
dnf install -y docker git openssl nftables
# Share one lifetime egress quota across host and forwarded container traffic.
# Reserve 100 MB of the estimated 1 GB for provisioning and metering differences.
egress_device=$(ip -4 route show default | awk '$1 == "default" {print $5; exit}')
[[ "$egress_device" =~ ^[a-zA-Z0-9_.-]+$ ]]
nft -f - <<NFT
table inet orzell_acceptance_egress {
  quota session_egress { over 900000000 bytes; }
  chain host_egress {
    type filter hook output priority -10; policy accept;
    oifname "$egress_device" quota name "session_egress" drop
  }
  chain container_egress {
    type filter hook forward priority -10; policy accept;
    oifname "$egress_device" quota name "session_egress" drop
  }
}
NFT
nft list quota inet orzell_acceptance_egress session_egress >/dev/null
# A reboot must leave Docker stopped if the lifetime quota no longer exists.
install -d /etc/systemd/system/docker.service.d
cat > /etc/systemd/system/docker.service.d/orzell-egress.conf <<'UNIT'
[Service]
ExecStartPre=/usr/sbin/nft list quota inet orzell_acceptance_egress session_egress
UNIT
systemctl daemon-reload
systemctl enable --now docker
fallocate -l 1G "$root/swap"
chmod 600 "$root/swap"
mkswap "$root/swap" >/dev/null
swapon "$root/swap"
git init -q app
git -C app fetch --depth=1 https://github.com/umutbarut7-svg/Beauty-platform.git "$CANDIDATE"
git -C app checkout --detach FETCH_HEAD
test "$(git -C app rev-parse HEAD)" = "$CANDIDATE"
cd app
docker build --pull --label "org.opencontainers.image.revision=$CANDIDATE" -t orzell-218 -f - . <<'DOCKER'
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@10.28.1
WORKDIR /repo
COPY . .
ENV EXPO_PUBLIC_API_URL=https://acceptance-218.orzell.app/api \
    NEXT_PUBLIC_API_URL=https://acceptance-218.orzell.app/api \
    EXPO_PUBLIC_ORZELL_WEB_ORIGIN=https://acceptance-218.orzell.app \
    EXPO_PUBLIC_ORZELL_EVERYWHERE_ENABLED=true NEXT_TELEMETRY_DISABLED=1 EXPO_NO_TELEMETRY=1
RUN pnpm install --frozen-lockfile \
 && DATABASE_URL=postgresql://unused:unused@127.0.0.1:5432/unused pnpm --filter @beauty-platform/api prisma:generate \
 && pnpm --filter @beauty-platform/types build \
 && pnpm --filter @beauty-platform/api build \
 && pnpm --filter @beauty-platform/mobile build \
 && NODE_OPTIONS=--max-old-space-size=1300 pnpm --filter @beauty-platform/admin exec next build --webpack
DOCKER
cd "$root"
test "$(docker image inspect orzell-218 --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$CANDIDATE"
docker network create --internal acc218-db
docker network create acc218-edge
db_password=$(openssl rand -hex 32)
{
  printf 'POSTGRES_PASSWORD=%s\n' "$db_password"
  printf 'POSTGRES_USER=acceptance218\nPOSTGRES_DB=acceptance218\n'
} > postgres.env
{
  printf 'DATABASE_URL=postgresql://acceptance218:%s@db:5432/acceptance218?schema=public\n' "$db_password"
  printf 'JWT_ACCESS_SECRET=%s\nJWT_REFRESH_SECRET=%s\n' "$(openssl rand -hex 48)" "$(openssl rand -hex 48)"
  printf 'WEBHOOK_ENCRYPTION_KEY=%s\nPUSH_TOKEN_ENCRYPTION_KEY=%s\n' "$(openssl rand -base64 32)" "$(openssl rand -base64 32)"
  cat <<'ENV'
NODE_ENV=production
CORS_ORIGINS=https://acceptance-218.orzell.app
TRUST_PROXY=false
EXTERNAL_REQUEST_TIMEOUT_MS=10000
RETRY_MAX_ATTEMPTS=3
RATE_LIMIT_DEFAULT=400
RATE_LIMIT_WINDOW_MS=60000
STAGE33_MVP_ENABLED=true
MVP_INVENTORY_ENABLED=true
MVP_AI_ENABLED=false
MVP_S3_ENABLED=false
MVP_REDIS_ENABLED=false
MVP_SEMANTIC_ENABLED=false
ORZELL_EVERYWHERE_ENABLED=true
ORZELL_PUBLIC_ORIGIN=https://acceptance-218.orzell.app
ORZELL_PUBLIC_API_ORIGIN=https://acceptance-218.orzell.app
ORZELL_PUBLIC_API_PATH_PREFIX=/api
ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED=true
ORZELL_IOS_APPLICATION_IDENTIFIER=CDL78S6U9A.com.orzell.app.acceptance218
ENV
} > app.env
unset db_password
docker run -d --restart unless-stopped --name db --network acc218-db --env-file postgres.env \
  pgvector/pgvector:0.8.7-pg17-trixie >/dev/null
for n in $(seq 1 45); do
  if docker exec db pg_isready -h 127.0.0.1 -U acceptance218 -d acceptance218 >/dev/null; then break; fi
  sleep 2
done
docker exec db pg_isready -h 127.0.0.1 -U acceptance218 -d acceptance218 >/dev/null
docker run --rm --network acc218-db --env-file app.env orzell-218 pnpm --filter @beauty-platform/api prisma:migrate
docker create --name api --restart unless-stopped --network acc218-db --env-file app.env \
  -w /repo/apps/api orzell-218 node dist/main.js >/dev/null
docker start api >/dev/null
test "$(docker inspect api --format '{{.Image}}')" = "$(docker image inspect orzell-218 --format '{{.Id}}')"
for n in $(seq 1 45); do
  if docker exec api node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))'; then break; fi
  sleep 2
done
docker exec api node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>{if(!r.ok)process.exit(1)})'
printf '%s' '__TESTER_PUBLIC_KEY__' | base64 -d > tester-public.pem
fixture_password=$(openssl rand -hex 24)
printf 'FIXTURE_PASSWORD=%s\n' "$fixture_password" > fixture.env
printf '%s' "$fixture_password" | openssl pkeyutl -encrypt -pubin -inkey tester-public.pem \
  -pkeyopt rsa_padding_mode:oaep -pkeyopt rsa_oaep_md:sha256 -pkeyopt rsa_mgf1_md:sha256 \
  | openssl base64 -A > password-envelope.txt
unset fixture_password
rm -- tester-public.pem
cat > fixture.cjs <<'NODE'
const { generateKeyPairSync, sign, randomUUID } = require("node:crypto");
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const password = process.env.FIXTURE_PASSWORD;
const syntheticEmail = name => name + "@acceptance218.example.test";
let stage = "fresh-database";
let httpStatus = 0;
function checkpoint(name) { stage = name; httpStatus = 0; console.error("FIXTURE_STEP=" + name); }
async function call(step, path, token, body, method = "POST") {
  checkpoint(step);
  const r = await fetch("http://api:3001" + path, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body)
  });
  httpStatus = r.status;
  if (!r.ok) throw Error("Fixture HTTP failure");
  const raw = await r.text();
  return raw.length ? JSON.parse(raw) : null;
}
async function main() {
  if (new URL(process.env.DATABASE_URL).hostname !== "db" ||
      new URL(process.env.DATABASE_URL).pathname !== "/acceptance218" ||
      await db.user.count() !== 0) throw Error("Fixture requires a fresh isolated database");
  const accounts = {};
  for (const name of ["owner", "customer", "staff", "other"]) {
    accounts[name] = await call("register-" + name, "/auth/register", null, { email: syntheticEmail(name), password });
  }
  const owner = accounts.owner.accessToken;
  const other = accounts.other.accessToken;
  const business = await call("business-a", "/businesses", owner, { name: "ORZELL Kabul A", timezone: "Europe/Istanbul" });
  const separate = await call("business-b", "/businesses", other, { name: "ORZELL Kabul B", timezone: "Europe/Istanbul" });
  const b = "/businesses/" + business.id;
  await call("publish-business", b, owner, { isPublic: true }, "PATCH");
  const category = await call("category", b + "/service-categories", owner, { name: "Kabul" });
  const service = await call("catalog-service", b + "/services", owner, { categoryId: category.id, name: "Sentetik Hizmet", durationMinutes: 30, price: "100.00", currency: "TRY" });
  const location = await call("location", b + "/locations", owner, { name: "Kabul A", address: "Sentetik Adres", city: "Test" });
  await call("staff-membership", b + "/members", owner, { email: syntheticEmail("staff"), role: "STAFF" });
  const staffFields = { firstName: "Kabul", lastName: "Personeli", displayName: "Kabul Personeli" };
  if (process.env.VERIFY_LEGACY_STAFF_CREATE === "true") {
    let rejected = false;
    try {
      await call("legacy-staff-profile", b + "/staff", owner, { ...staffFields, locationIds: [location.id] });
    } catch (error) {
      if (httpStatus !== 500) throw error;
      rejected = true;
    }
    if (!rejected || await db.staff.count({ where: { businessId: business.id } }) !== 0)
      throw Error("Expected the legacy nested creation to fail without a partial staff record");
    console.error("FIXTURE_LEGACY_STAFF_CREATE=HTTP_500_NO_WRITE");
    // Replay the API's exact nested Prisma operation on the disposable database.
    checkpoint("legacy-staff-prisma");
    try {
      await db.staff.create({
        data: { ...staffFields, businessId: business.id, userId: undefined,
          locations: { create: [{ businessId: business.id, locationId: location.id }] } },
        include: { locations: true },
      });
      throw Error("Expected nested Prisma location creation to fail");
    } catch (error) {
      if (["P2003", "P2011"].includes(error?.code))
        console.error("FIXTURE_LEGACY_STAFF_CREATE_CAUSE=PRISMA_" + error.code);
      else if (error?.name === "PrismaClientValidationError" &&
               /Unknown argument .?(businessId|locationId)/.test(error.message))
        console.error("FIXTURE_LEGACY_STAFF_CREATE_CAUSE=INVALID_NESTED_STAFF_LOCATION_ARGUMENT");
      else if (error?.name === "PrismaClientValidationError" &&
               /Argument .?location.? is missing/.test(error.message))
        console.error("FIXTURE_LEGACY_STAFF_CREATE_CAUSE=MISSING_NESTED_LOCATION_RELATION");
      else {
        const name = /^PrismaClient[A-Za-z]+Error$/.test(error?.name) ? error.name : "UNKNOWN";
        console.error("FIXTURE_LEGACY_STAFF_CREATE_CAUSE=UNCLASSIFIED TYPE=" + name);
        throw error;
      }
    }
  }
  // The fixed candidate's create endpoint fails for nested location inserts.
  // Its update endpoint manages the composite staff/location relation transactionally.
  const staff = await call("staff-profile", b + "/staff", owner, { ...staffFields, userId: accounts.staff.user.id });
  await call("staff-location", b + "/staff/" + staff.id, owner, { locationIds: [location.id] }, "PATCH");
  await call("staff-service", b + "/staff/" + staff.id + "/services/" + service.id, owner, {});
  const days = "MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY".split(" ");
  await call("business-hours", b + "/working-hours", owner, { hours: days.map(dayOfWeek => ({ dayOfWeek, isOpen: true, openTime: "08:00", closeTime: "18:00" })) }, "PUT");
  await call("staff-hours", b + "/staff/" + staff.id + "/working-hours", owner, { hours: days.map(dayOfWeek => ({ dayOfWeek, startTime: "08:00", endTime: "18:00", isActive: true })) }, "PUT");
  await call("booking-settings", b + "/settings", owner, { bookingEnabled: true }, "PATCH");
  checkpoint("customer-profile");
  const customer = await db.customer.findUniqueOrThrow({ where: { userId: accounts.customer.user.id } });
  checkpoint("customer-card-a");
  const card = await db.businessCustomer.create({ data: { businessId: business.id, userCustomerId: customer.id, firstName: "Sentetik", lastName: "Müşteri", email: syntheticEmail("customer"), bookingProfile: true } });
  checkpoint("customer-card-b");
  await db.businessCustomer.create({ data: { businessId: separate.id, firstName: "Yalnız", lastName: "İşletme B", email: syntheticEmail("private-b") } });
  checkpoint("appointment-history");
  await db.appointment.createMany({ data: Array.from({length: 205}, (_, i) => {
    const startsAt = new Date(Date.now() - (i + 1) * 86400000);
    return { businessId: business.id, customerId: customer.id, businessCustomerId: card.id, serviceId: service.id, locationId: location.id, staffId: staff.id,
      startsAt, endsAt: new Date(+startsAt + 1800000), status: "COMPLETED", price: "100.00", currency: "TRY" };
  }) });
  checkpoint("synthetic-user-check");
  if ((await db.user.findMany({select:{email:true}})).some(u => !u.email.endsWith("@acceptance218.example.test")))
    throw Error("Unexpected fixture users");
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const today = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const end = new Date(today + "T00:00:00+03:00");
  const start = new Date(+end - 86400000);
  const ledgerTime = new Date(+start + 43200000);
  const signerId = "acceptance218-fixture";
  const evidence = [];
  for (const [method, collectedMinor, refundedMinor] of [
    ["POS", "10000", "1500"], ["BANK_TRANSFER", "9000", "1000"],
  ]) {
    const base = { businessId: business.id, currency: "TRY", tenderMethod: method, createdAt: ledgerTime };
    checkpoint("ledger-charge-" + method);
    const charge = await db.financialLedgerEntry.create({ data: {
      ...base, type: "CHARGE", amountMinor: BigInt(collectedMinor),
      sourceType: "APPOINTMENT", sourceId: randomUUID(), idempotencyKey: randomUUID(), reason: "Synthetic charge",
    } });
    checkpoint("ledger-refund-" + method);
    await db.financialLedgerEntry.create({ data: {
      ...base, type: "REFUND", amountMinor: BigInt(refundedMinor), reversalOfId: charge.id,
      sourceType: "REFUND", sourceId: randomUUID(), idempotencyKey: randomUUID(), reason: "Synthetic refund",
    } });
    const make = (collected, refunded) => {
      const payload = { version: "ORZELL_TENDER_TOTALS_V1", evidenceId: randomUUID(), signerId,
        businessId: business.id, method, currency: "TRY", start: start.toISOString(), end: end.toISOString(),
        issuedAt: end.toISOString(), coverage: "COMPLETE", basis: "GROSS_TRANSACTIONS",
        collectedMinor: collected, refundedMinor: refunded };
      return { ...payload, signature: sign(null, Buffer.from(JSON.stringify(Object.values(payload))), privateKey).toString("base64url") };
    };
    evidence.push({ match: make(collectedMinor, refundedMinor),
      discrepancy: make((BigInt(collectedMinor) - 100n).toString(), refundedMinor) });
  }
  checkpoint("proof");
  console.log(JSON.stringify({ candidate: process.env.CANDIDATE, database: "synthetic-only",
    businessId: business.id, serviceId: service.id, customerCardId: card.id, historyRows: 205,
    staffId: staff.id, locationId: location.id, categoryId: category.id,
    signerId, publicKey: publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    finance: { day: new Date(+end - 1).toISOString().slice(0, 10), evidence } }));
}
main().catch((error) => {
  const code = typeof error?.code === "string" && /^P[0-9]{4}$/.test(error.code) ? error.code : "NONE";
  console.error("FIXTURE_FAILED_STEP=" + stage + " HTTP=" + httpStatus + " PRISMA=" + code);
  process.exitCode = 1;
}).finally(() => db.$disconnect());
NODE
# Mount the seed in the application package so it can resolve its own Prisma client.
docker run --rm --network acc218-db --env-file app.env --env-file fixture.env \
  --env "CANDIDATE=$CANDIDATE" --mount "type=bind,src=$root/fixture.cjs,dst=/repo/apps/api/fixture.cjs,readonly" \
  -w /repo/apps/api orzell-218 node fixture.cjs > fixture.json
rm -- postgres.env fixture.env
docker run --rm --network none --mount "type=bind,src=$root/fixture.json,dst=/tmp/fixture.json,readonly" orzell-218 node -e '
const d = require("/tmp/fixture.json");
if (!/^[a-z0-9-]+$/i.test(d.businessId) || d.signerId !== "acceptance218-fixture" || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.publicKey)) process.exit(1);
console.log("ORZELL_SIGNED_TENDER_ENABLED=true");
console.log("ORZELL_SIGNED_TENDER_BUSINESS_ID=" + d.businessId);
console.log("ORZELL_SIGNED_TENDER_SIGNER_ID=" + d.signerId);
console.log("ORZELL_SIGNED_TENDER_PUBLIC_KEY_DER_BASE64=" + d.publicKey);
' >> app.env
docker rm -f api >/dev/null
docker run -d --name api --restart unless-stopped --network acc218-db --env-file app.env \
  -w /repo/apps/api orzell-218 node dist/main.js >/dev/null
image_id=$(docker inspect api --format '{{.Image}}')
test "$image_id" = "$(docker image inspect orzell-218 --format '{{.Id}}')"
test "$(docker inspect api --format '{{len .NetworkSettings.Networks}}')" = 1
docker exec api node -e '
const disabled = ["MVP_AI_ENABLED", "MVP_SEMANTIC_ENABLED", "MVP_S3_ENABLED", "MVP_REDIS_ENABLED"];
const credentials = ["OPENAI_API_KEY", "AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"];
if (!disabled.every(key => process.env[key] === "false") ||
    credentials.some(key => process.env[key]) ||
    new URL(process.env.DATABASE_URL).hostname !== "db") process.exit(1);
'
sed -i '1s/^{/{"imageId":"'"$image_id"'","providerNetwork":"internal",/' fixture.json
test "$(docker inspect db --format '{{len .NetworkSettings.Networks}}')" = 1
test "$(docker network inspect acc218-db --format '{{.Internal}}')" = true
test -z "$(docker port db)"
docker run -d --name admin --restart unless-stopped --network acc218-edge --env-file app.env \
  orzell-218 pnpm --filter @beauty-platform/admin start --hostname 0.0.0.0 >/dev/null
web=$(docker create orzell-218)
docker cp "$web:/repo/apps/mobile/dist" "$root/web"
docker rm "$web" >/dev/null
chmod -R a+rX "$root/web"
cat > Caddyfile <<'CADDY'
acceptance-218.orzell.app {
  header X-Robots-Tag "noindex, nofollow"
  handle /__acceptance218 {
    root * /srv/proof
    rewrite * /fixture.json
    file_server
  }
  handle /__acceptance218-password {
    root * /srv/proof
    rewrite * /password-envelope.txt
    file_server
  }
  handle /api/auth/register {
    respond 403
  }
  handle_path /api/* {
    reverse_proxy api:3001
  }
  @next path / /login /customer /waitlist /discover /discover/service /book/service /_next/* /orzell-original-reference.jpg
  handle /.well-known/apple-app-site-association {
    header Content-Type application/json
    respond `{"applinks":{"details":[{"appIDs":["CDL78S6U9A.com.orzell.app.acceptance218"],"components":[{"/":"/discover/service"}]}]}}` 200
  }
  handle @next {
    reverse_proxy admin:3000
  }
  handle {
    root * /srv/web
    try_files {path} /index.html
    file_server
  }
}
CADDY
# The proof contains synthetic IDs only and is served only after all isolation checks.
chmod 644 fixture.json password-envelope.txt
docker create --name gateway --restart unless-stopped --network acc218-edge -p 80:80 -p 443:443 \
  --mount "type=bind,src=$root/Caddyfile,dst=/etc/caddy/Caddyfile,readonly" \
  --mount "type=bind,src=$root/web,dst=/srv/web,readonly" \
  --mount "type=bind,src=$root/fixture.json,dst=/srv/proof/fixture.json,readonly" \
  --mount "type=bind,src=$root/password-envelope.txt,dst=/srv/proof/password-envelope.txt,readonly" \
  caddy:2-alpine >/dev/null
docker network connect acc218-db gateway
docker start gateway >/dev/null
