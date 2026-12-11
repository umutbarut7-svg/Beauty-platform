"use strict";

const assert = require("node:assert/strict");
const { PrismaClient } = require("@prisma/client");
const proof = require("/tmp/proof.json");
const db = new PrismaClient();
let stage = "database-readback";

async function request(
  path,
  { method = "GET", body, token, status = 200 } = {},
) {
  const response = await fetch("http://api:3001" + path, {
    method,
    headers: {
      ...(body && { "content-type": "application/json" }),
      ...(token && { authorization: "Bearer " + token }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(response.status, status);
  if (status === 200 || status === 201) return response.json();
}

async function main() {
  assert.equal(proof.candidate, process.env.CANDIDATE);
  assert.equal(proof.database, "synthetic-only");
  const {
    businessId,
    serviceId,
    customerCardId,
    staffId,
    locationId,
    categoryId,
  } = proof;
  assert.equal(
    await db.business.count({ where: { id: businessId, isPublic: true } }),
    1,
  );
  assert.equal(
    await db.businessSettings.count({
      where: { businessId, bookingEnabled: true },
    }),
    1,
  );
  assert.equal(
    await db.service.count({
      where: { id: serviceId, businessId, categoryId },
    }),
    1,
  );
  assert.equal(
    await db.location.count({ where: { id: locationId, businessId } }),
    1,
  );
  assert.equal(
    await db.businessMember.count({
      where: {
        businessId,
        role: "STAFF",
        user: { email: "staff@acceptance218.example.test" },
      },
    }),
    1,
  );
  assert.equal(
    await db.staffLocation.count({
      where: { businessId, staffId, locationId },
    }),
    1,
  );
  assert.equal(
    await db.staffProfileService.count({
      where: { businessId, staffId, serviceId },
    }),
    1,
  );
  assert.equal(
    await db.workingHour.count({ where: { businessId, isOpen: true } }),
    7,
  );
  assert.equal(
    await db.staffWorkingHour.count({
      where: { businessId, staffId, isActive: true },
    }),
    7,
  );
  assert.equal(
    await db.businessCustomer.count({
      where: { id: customerCardId, businessId, bookingProfile: true },
    }),
    1,
  );
  assert.equal(await db.user.count(), 4);
  assert.equal(await db.business.count(), 2);
  assert.equal(
    await db.appointment.count({
      where: {
        businessId,
        serviceId,
        businessCustomerId: customerCardId,
        status: "COMPLETED",
      },
    }),
    205,
  );
  assert.equal(
    await db.staff.count({
      where: {
        businessId,
        user: { email: "staff@acceptance218.example.test" },
      },
    }),
    1,
  );
  assert.equal(
    await db.financialLedgerEntry.count({ where: { businessId } }),
    4,
  );

  stage = "authenticated-readback";
  const signIn = (name) =>
    request("/auth/login", {
      method: "POST",
      body: {
        email: name + "@acceptance218.example.test",
        password: process.env.FIXTURE_PASSWORD,
      },
    });
  const owner = (await signIn("owner")).accessToken;
  const foreign = (await signIn("other")).accessToken;
  const path = "/businesses/" + businessId + "/financial/signed-tender";
  assert.equal((await request(path, { token: owner })).enabled, true);
  await request(path, { token: foreign, status: 403 });
  await request(path, { status: 401 });

  stage = "signed-financial-readback";
  const methods = new Set();
  for (const group of proof.finance.evidence) {
    for (const [key, status, variance] of [
      ["match", "TOTALS_MATCH", "0"],
      ["discrepancy", "REVIEW_REQUIRED", "-100"],
    ]) {
      const evidence = group[key];
      methods.add(evidence.method);
      const result = await request(path + "/compare", {
        method: "POST",
        status: 201,
        token: owner,
        body: { day: proof.finance.day, method: evidence.method, evidence },
      });
      assert.equal(result.status, status);
      assert.equal(result.netVarianceMinor, variance);
      assert.equal(result.persisted, false);
    }
  }
  assert.deepEqual([...methods].sort(), ["BANK_TRANSFER", "POS"]);
  assert.equal(
    await db.financialLedgerEntry.count({ where: { businessId } }),
    4,
  );
}

main()
  .catch((error) => {
    const status =
      Number.isInteger(error?.actual) &&
      error.actual >= 400 &&
      error.actual <= 599
        ? error.actual
        : "NONE";
    console.error("FIXTURE_READBACK_FAILED=" + stage + " HTTP=" + status);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
