#!/bin/bash
set -euo pipefail
umask 077
root=/opt/orzell-acceptance-218
mkdir -p "$root"
cd "$root"
dnf install -y docker git openssl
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
# The export uses the acceptance URL even if Metro fails to inline the variable.
sed -i "s|https://preview.13-51-112-228.sslip.io/api|https://acceptance-218.orzell.app/api|g" apps/mobile/App.tsx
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
MVP_INVENTORY_ENABLED=false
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
docker network connect acc218-edge api
docker start api >/dev/null
test "$(docker inspect api --format '{{.Image}}')" = "$(docker image inspect orzell-218 --format '{{.Id}}')"
for n in $(seq 1 45); do
  if docker exec api node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))'; then break; fi
  sleep 2
done
docker exec api node -e 'fetch("http://127.0.0.1:3001/health/ready").then(r=>{if(!r.ok)process.exit(1)})'
printf 'FIXTURE_PASSWORD=%s\n' "$FIXTURE_PASSWORD" > fixture.env
cat > fixture.cjs <<'NODE'
const { PrismaClient } = require("@prisma/client");
const db = new PrismaClient();
const password = process.env.FIXTURE_PASSWORD;
const syntheticEmail = name => name + "@acceptance218.example.test";
async function call(path, token, body, method = "POST") {
  const r = await fetch("http://api:3001" + path, {
    method, headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
    body: JSON.stringify(body)
  });
  if (!r.ok) throw Error(method + " " + path + " HTTP " + r.status);
  return r.json();
}
async function main() {
  if (new URL(process.env.DATABASE_URL).hostname !== "db" ||
      new URL(process.env.DATABASE_URL).pathname !== "/acceptance218" ||
      await db.user.count() !== 0) throw Error("Fixture requires a fresh isolated database");
  const accounts = {};
  for (const name of ["owner", "customer", "staff", "other"]) {
    accounts[name] = await call("/auth/register", null, { email: syntheticEmail(name), password });
  }
  const owner = accounts.owner.accessToken;
  const other = accounts.other.accessToken;
  const business = await call("/businesses", owner, { name: "ORZELL Kabul A", timezone: "Europe/Istanbul" });
  const separate = await call("/businesses", other, { name: "ORZELL Kabul B", timezone: "Europe/Istanbul" });
  const b = "/businesses/" + business.id;
  await call(b, owner, { isPublic: true }, "PATCH");
  const category = await call(b + "/service-categories", owner, { name: "Kabul" });
  const service = await call(b + "/services", owner, { categoryId: category.id, name: "Sentetik Hizmet", durationMinutes: 30, price: "100.00", currency: "TRY" });
  const location = await call(b + "/locations", owner, { name: "Kabul A", address: "Sentetik Adres", city: "Test" });
  await call(b + "/members", owner, { email: syntheticEmail("staff"), role: "STAFF" });
  const staff = await call(b + "/staff", owner, { firstName: "Kabul", lastName: "Personeli", displayName: "Kabul Personeli", locationIds: [location.id] });
  await call(b + "/staff/" + staff.id + "/services/" + service.id, owner, {});
  const days = "MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY".split(" ");
  await call(b + "/working-hours", owner, { hours: days.map(dayOfWeek => ({ dayOfWeek, isOpen: true, openTime: "08:00", closeTime: "18:00" })) }, "PUT");
  await call(b + "/staff/" + staff.id + "/working-hours", owner, { hours: days.map(dayOfWeek => ({ dayOfWeek, startTime: "08:00", endTime: "18:00", isActive: true })) }, "PUT");
  await call(b + "/settings", owner, { bookingEnabled: true }, "PATCH");
  const customer = await db.customer.findUniqueOrThrow({ where: { userId: accounts.customer.user.id } });
  const card = await db.businessCustomer.create({ data: { businessId: business.id, userCustomerId: customer.id, firstName: "Sentetik", lastName: "Müşteri", email: syntheticEmail("customer"), bookingProfile: true } });
  await db.businessCustomer.create({ data: { businessId: separate.id, firstName: "Yalnız", lastName: "İşletme B", email: syntheticEmail("private-b") } });
  await db.appointment.createMany({ data: Array.from({length: 205}, (_, i) => {
    const startsAt = new Date(Date.now() - (i + 1) * 86400000);
    return { businessId: business.id, customerId: customer.id, businessCustomerId: card.id, serviceId: service.id, locationId: location.id, staffId: staff.id,
      startsAt, endsAt: new Date(+startsAt + 1800000), status: "COMPLETED", price: "100.00", currency: "TRY" };
  }) });
  if ((await db.user.findMany({select:{email:true}})).some(u => !u.email.endsWith("@acceptance218.example.test")))
    throw Error("Unexpected fixture users");
  console.log(JSON.stringify({ candidate: process.env.CANDIDATE, database: "synthetic-only", businessId: business.id, serviceId: service.id, customerCardId: card.id, historyRows: 205 }));
}
main().catch(() => { console.error("Synthetic acceptance fixture failed"); process.exitCode = 1; }).finally(() => db.$disconnect());
NODE
# Mount the seed in the application package so it can resolve its own Prisma client.
docker run --rm --network acc218-db --env-file app.env --env-file fixture.env \
  --env "CANDIDATE=$CANDIDATE" --mount "type=bind,src=$root/fixture.cjs,dst=/repo/apps/api/fixture.cjs,readonly" \
  -w /repo/apps/api orzell-218 node fixture.cjs > fixture.json
rm -- fixture.env postgres.env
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
  handle /api/auth/register {
    respond 403
  }
  handle_path /api/* {
    reverse_proxy api:3001
  }
  @next path /.well-known/apple-app-site-association /discover/service /book/service /_next/* /orzell-original-reference.jpg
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
chmod 644 fixture.json
docker run -d --name gateway --restart unless-stopped --network acc218-edge -p 80:80 -p 443:443 \
  --mount "type=bind,src=$root/Caddyfile,dst=/etc/caddy/Caddyfile,readonly" \
  --mount "type=bind,src=$root/web,dst=/srv/web,readonly" \
  --mount "type=bind,src=$root/fixture.json,dst=/srv/proof/fixture.json,readonly" \
  caddy:2-alpine >/dev/null
