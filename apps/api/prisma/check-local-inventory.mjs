import assert from "node:assert/strict";
import console from "node:console";
import { randomUUID } from "node:crypto";
import process from "node:process";

const password = process.env.ORZELL_DEMO_PASSWORD;
assert(password, "Set ORZELL_DEMO_PASSWORD for the local demo account.");

const origin = "http://127.0.0.1:3101";
async function request(path, { body, token } = {}) {
  const response = await globalThis.fetch(origin + path, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body && { "Content-Type": "application/json" }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
    redirect: "error",
    signal: globalThis.AbortSignal.timeout(15000),
  });
  assert(response.ok, `${path}: HTTP ${response.status}`);
  return response.json();
}

const { accessToken: token } = await request("/auth/login", {
  body: { email: "owner@example.invalid", password },
});
assert(token, "Login response has no access token.");
console.log("PASS demo login");

const path = "/businesses/demo-business/products";
const id = randomUUID();
const sku = `ACCEPT-360-${id.toUpperCase()}`;
const body = {
  idempotencyKey: `web-import:${id}`,
  products: [
    {
      sku,
      name: "Sentetik kabul ürünü",
      price: "10.00",
      currency: "TRY",
      unit: "UNIT",
      lowStockThreshold: "0",
    },
  ],
};
const first = await request(path + "/import/confirmed", { body, token });
assert.equal(first.idempotencyKey, body.idempotencyKey);
assert.equal(first.businessId, "demo-business");
assert.equal(first.items.length, 1);
assert.equal(first.items[0].sku, sku);
assert(first.items[0].id);
const replay = await request(path + "/import/confirmed", { body, token });
assert.deepEqual(replay, first, "Replay returned a different receipt.");

const matches = [];
let cursor;
do {
  const page = await request(
    path + (cursor ? `?after=${encodeURIComponent(cursor)}` : ""),
    { token },
  );
  matches.push(...page.items.filter((item) => item.sku === sku));
  cursor = page.nextCursor;
} while (cursor);
assert.deepEqual(
  matches.map((item) => item.id),
  [first.items[0].id],
);
console.log(`PASS confirmed import, same receipt, one stock record (${sku})`);
