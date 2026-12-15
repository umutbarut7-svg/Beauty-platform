import { describe, expect, it, vi } from "vitest";
import {
  TenderLinkService,
  externalReferenceHash,
} from "./tender-link.service.js";
const user = {
  id: "actor",
  email: "actor@example.test",
  role: "BUSINESS_OWNER" as const,
};
const input = {
  day: "2026-01-01",
  method: "POS" as const,
  requestId: "request",
  ledgerEntryId: "charge",
  sourceAlias: "TERMINAL-1",
  reference: "TX-123",
  type: "CHARGE" as const,
  amountMinor: "250",
};
const row = {
  id: "link",
  businessId: "a",
  actorId: "actor",
  requestId: "request",
  ledgerEntryId: "charge",
  referenceHash: externalReferenceHash("a", "POS", "TERMINAL-1", "TX-123"),
  method: "POS",
  currency: "TRY",
  type: "CHARGE",
  amountMinor: 250n,
  day: input.day,
  timezone: "Europe/Istanbul",
  status: "ACTIVE",
  createdAt: new Date(),
  revokedAt: null,
};
function fixture() {
  const links = {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(row),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    findFirstOrThrow: vi.fn(),
  };
  const ledger = {
    findFirst: vi
      .fn()
      .mockResolvedValue({ id: "charge", type: "CHARGE", amountMinor: 250n }),
    findMany: vi.fn().mockResolvedValue([]),
  };
  const audit = vi.fn();
  const db = {
    business: {
      findUnique: vi.fn().mockResolvedValue({ timezone: "Europe/Istanbul" }),
    },
    externalTenderLink: links,
    financialLedgerEntry: ledger,
    effectiveLedgerEntry: ledger,
    auditLog: { create: audit },
    $queryRawUnsafe: vi.fn(),
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  return {
    service: new TenderLinkService(db as never, permissions as never),
    db,
    links,
    ledger,
    audit,
    permissions,
  };
}
describe("manual statement links", () => {
  it("uses tenant, day, method and exact amount, never verifies bank provenance", async () => {
    const { service, links, ledger, audit } = fixture();
    const result = await service.link(user, "a", input);
    expect(result).toMatchObject({
      provenance: "OPERATOR_ATTESTED_UNVERIFIED",
      amountMinor: "250",
      status: "ACTIVE",
    });
    expect(result).not.toHaveProperty("referenceHash");
    expect(ledger.findFirst).toHaveBeenCalledWith({
      where: expect.objectContaining({
        businessId: "a",
        id: "charge",
        currency: "TRY",
        tenderMethod: "POS",
        createdAt: {
          gte: new Date("2025-12-31T21:00:00Z"),
          lt: new Date("2026-01-01T21:00:00Z"),
        },
      }),
    });
    expect(links.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ referenceHash: row.referenceHash }),
    });
    expect(audit).toHaveBeenCalledTimes(1);
  });
  it("rejects foreign or mismatching records and duplicate external reference", async () => {
    const { service, ledger, links } = fixture();
    ledger.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ type: "REFUND", amountMinor: 250n });
    await expect(service.link(user, "a", input)).rejects.toThrow("not found");
    await expect(service.link(user, "a", input)).rejects.toThrow(
      "does not match",
    );
    links.findFirst.mockResolvedValueOnce(row);
    await expect(service.link(user, "a", input)).rejects.toThrow(
      "already linked",
    );
    expect(links.create).not.toHaveBeenCalled();
  });
  it("replays immutable request and refuses changed payload", async () => {
    const { service, links } = fixture();
    links.findUnique.mockResolvedValue(row);
    await expect(service.link(user, "a", input)).resolves.toMatchObject({
      id: "link",
    });
    await expect(
      service.link(user, "a", { ...input, amountMinor: "251" }),
    ).rejects.toThrow("already used");
    expect(links.create).not.toHaveBeenCalled();
  });
  it("requires supervisory permission for revocation, without ledger mutation", async () => {
    const { service, links, permissions, audit } = fixture();
    permissions.assertBusinessAccess
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error("Denied"));
    await expect(service.revoke(user, "a", "link")).rejects.toThrow("Denied");
    links.findFirst.mockResolvedValue(row);
    links.findFirstOrThrow.mockResolvedValue({
      ...row,
      status: "REVOKED",
      revokedAt: new Date(),
    });
    await expect(service.revoke(user, "a", "link")).resolves.toMatchObject({
      status: "REVOKED",
    });
    expect(links.updateMany).toHaveBeenCalledWith({
      where: { businessId: "a", id: "link", status: "ACTIVE" },
      data: expect.objectContaining({
        status: "REVOKED",
        revokedById: "actor",
      }),
    });
    expect(audit).toHaveBeenCalledTimes(1);
  });
  it("hashes separate tenant, source and method references independently", () => {
    expect(externalReferenceHash("b", "POS", "TERMINAL-1", "TX-123")).not.toBe(
      row.referenceHash,
    );
    expect(
      externalReferenceHash("a", "BANK_TRANSFER", "TERMINAL-1", "TX-123"),
    ).not.toBe(row.referenceHash);
    expect(() =>
      externalReferenceHash("a", "POS", "invalid alias", "TX-123"),
    ).toThrow();
  });
});
