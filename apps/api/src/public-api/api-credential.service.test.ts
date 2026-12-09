/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { ApiCredentialService } from "./api-credential.service.js";
const hash = (x: string) => createHash("sha256").update(x).digest("hex");
function setup(overrides: any = {}) {
  const credential = {
    id: "credential",
    keyId: "pk_test",
    secretHash: hash("secret"),
    revokedAt: null,
    expiresAt: null,
    client: {
      id: "client",
      status: "ACTIVE",
      application: {
        id: "app",
        businessId: "tenant-a",
        createdBy: "owner",
        status: "ACTIVE",
        business: { status: "ACTIVE" },
        grants: [{ scope: "business.read" }],
      },
    },
    ...overrides,
  };
  const db: any = {
    aPICredential: {
      findUnique: vi.fn().mockResolvedValue(credential),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    aPIClient: { findFirst: vi.fn().mockResolvedValue({ id: "client" }) },
  };
  db.$queryRawUnsafe = vi.fn();
  db.$transaction = vi.fn(
    async (callback: (tx: typeof db) => Promise<unknown>) => callback(db),
  );
  return { db, service: new ApiCredentialService(db) };
}
describe("ApiCredentialService", () => {
  it("authenticates a valid credential and derives tenant server-side", async () => {
    const { s } = { s: setup().service };
    await expect(s.authenticate("pk_test.secret")).resolves.toMatchObject({
      businessId: "tenant-a",
      scopes: ["business.read"],
    });
  });
  it("rejects invalid, revoked, and expired credentials", async () => {
    await expect(setup().service.authenticate("pk_test.wrong")).rejects.toThrow(
      "Invalid",
    );
    await expect(
      setup({ revokedAt: new Date() }).service.authenticate("pk_test.secret"),
    ).rejects.toThrow("inactive");
    await expect(
      setup({ expiresAt: new Date(0) }).service.authenticate("pk_test.secret"),
    ).rejects.toThrow("inactive");
  });
  it("fails closed for missing and unknown scopes", async () => {
    const service = setup().service;
    expect(() =>
      service.assertScope(
        {
          applicationId: "a",
          clientId: "c",
          credentialId: "k",
          businessId: "b",
          userId: "u",
          scopes: [],
        },
        "booking.write",
      ),
    ).toThrow("Insufficient");
    await expect(
      setup({
        client: {
          id: "client",
          status: "ACTIVE",
          application: {
            id: "app",
            businessId: "b",
            createdBy: "u",
            status: "ACTIVE",
            business: { status: "ACTIVE" },
            grants: [{ scope: "root.superuser" }],
          },
        },
      }).service.authenticate("pk_test.secret"),
    ).rejects.toThrow("Unknown scope");
  });
  it("returns a raw secret once while storing only its hash and fingerprint", async () => {
    const { db, service } = setup();
    db.aPICredential.create = vi.fn(async ({ data }: any) => ({
      id: "new",
      fingerprint: data.fingerprint,
      expiresAt: null,
    }));
    const issued = await service.issue("client");
    expect(issued.apiKey).toMatch(/^pk_[^.]+\.[A-Za-z0-9_-]+$/);
    const persisted = db.aPICredential.create.mock.calls[0][0].data;
    expect(persisted).not.toHaveProperty("secret");
    expect(persisted).not.toHaveProperty("apiKey");
    expect(persisted.secretHash).toHaveLength(64);
  });
});

describe("active credential authentication boundary", () => {
  it.each(["SUSPENDED", "INACTIVE"])("denies a %s business", async (status) => {
    const { db, service } = setup();
    const credential = await db.aPICredential.findUnique();
    credential.client.application.business.status = status;
    await expect(service.authenticate("pk_test.secret")).rejects.toThrow(
      "inactive",
    );
    expect(db.aPICredential.updateMany).not.toHaveBeenCalled();
  });

  it("rejects a credential invalidated after the initial read", async () => {
    const { db, service } = setup();
    db.aPICredential.updateMany.mockResolvedValue({ count: 0 });
    await expect(service.authenticate("pk_test.secret")).rejects.toThrow(
      "inactive",
    );
    expect(db.aPICredential.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "credential",
          revokedAt: null,
          client: expect.objectContaining({
            status: "ACTIVE",
            application: expect.objectContaining({
              businessId: "tenant-a",
              status: "ACTIVE",
              business: { status: "ACTIVE" },
              grants: { every: { scope: { in: ["business.read"] } } },
              AND: [{ grants: { some: { scope: "business.read" } } }],
            }),
          }),
        }),
        data: { lastUsedAt: expect.any(Date) },
      }),
    );
  });

  it.each([
    "pk_test.secret.extra",
    "pk_test.sec ret",
    "pk_test." + "a".repeat(256),
  ])("rejects malformed credentials before database access", async (raw) => {
    const { db, service } = setup();
    await expect(service.authenticate(raw)).rejects.toThrow(
      "Invalid API credential",
    );
    expect(db.aPICredential.findUnique).not.toHaveBeenCalled();
  });
});
