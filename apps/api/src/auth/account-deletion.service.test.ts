import { describe, expect, it, vi } from "vitest";
import { AccountDeletionService } from "./account-deletion.service.js";

vi.mock("bcryptjs", () => ({
  compare: vi.fn(async (password: string) => password === "correct"),
  hash: vi.fn(async () => "unusable-credential"),
}));

const subject = {
  id: "account-a",
  email: "a@example.invalid",
  role: "CUSTOMER",
} as const;
const operator = {
  id: "operator",
  email: "operator@example.invalid",
  role: "SUPER_ADMIN",
} as const;
const record = {
  id: "request-a",
  userId: subject.id,
  requestedAt: new Date(),
  completedAt: null,
};

function fixture() {
  const active = { passwordHash: "original", accountDeletedAt: null };
  const tx = {
    $queryRaw: vi
      .fn()
      .mockImplementation(async (strings: TemplateStringsArray) =>
        strings.join("").includes("FOR UPDATE") ? [active] : [],
      ),
    user: {
      findUnique: vi.fn().mockResolvedValue({ ...active, role: "SUPER_ADMIN" }),
      update: vi.fn(),
    },
    accountDeletionRequest: {
      upsert: vi.fn().mockResolvedValue(record),
      findUnique: vi.fn().mockResolvedValue(record),
      findUniqueOrThrow: vi.fn().mockResolvedValue(record),
      update: vi
        .fn()
        .mockResolvedValue({ id: record.id, completedAt: new Date() }),
    },
    mvpPhotoConsent: { updateMany: vi.fn() },
    mvpPhoto: {
      count: vi.fn().mockResolvedValue(0),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    mvpPhotoAnalysis: { updateMany: vi.fn(), deleteMany: vi.fn() },
    businessMember: { count: vi.fn().mockResolvedValue(0) },
    staff: { count: vi.fn().mockResolvedValue(0) },
    appointment: { count: vi.fn().mockResolvedValue(0) },
    refreshSession: { deleteMany: vi.fn() },
    pushDevice: { deleteMany: vi.fn() },
    notificationPreference: { deleteMany: vi.fn() },
    launchInterest: { deleteMany: vi.fn() },
    customerResultDemand: { deleteMany: vi.fn() },
    customer: { updateMany: vi.fn() },
  };
  const db = {
    ...tx,
    $transaction: async (action: (client: typeof tx) => unknown) => action(tx),
  };
  return { tx, service: new AccountDeletionService(db as never) };
}

describe("account deletion lifecycle", () => {
  it("checks the password and only requests erasure for the authenticated account", async () => {
    const { tx, service } = fixture();
    await expect(service.request(subject, "incorrect")).rejects.toMatchObject({
      status: 403,
    });
    expect(tx.accountDeletionRequest.upsert).not.toHaveBeenCalled();
    const result = await service.request(subject, "correct");
    expect(result.id).toBe(record.id);
    expect(tx.accountDeletionRequest.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: subject.id },
      }),
    );
    expect(tx.mvpPhoto.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ownerId: subject.id, deletedAt: null, revokedAt: null },
      }),
    );
  });

  it("rejects ordinary operators and an operator completing their own request", async () => {
    const { tx, service } = fixture();
    tx.user.findUnique.mockResolvedValueOnce({
      role: "CUSTOMER",
      accountDeletedAt: null,
    });
    await expect(
      service.complete(subject, record.id, "evidence-123"),
    ).rejects.toMatchObject({ status: 403 });
    tx.accountDeletionRequest.findUnique.mockResolvedValueOnce({
      ...record,
      userId: operator.id,
    });
    await expect(
      service.complete(operator, record.id, "evidence-123"),
    ).rejects.toMatchObject({ status: 403 });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("keeps the request pending if photos or appointments remain", async () => {
    const { tx, service } = fixture();
    tx.mvpPhoto.count.mockResolvedValueOnce(1);
    await expect(
      service.complete(operator, record.id, "evidence-123"),
    ).rejects.toMatchObject({ status: 409 });
    tx.appointment.count.mockResolvedValueOnce(1);
    await expect(
      service.complete(operator, record.id, "evidence-123"),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it("closes the approved subject and revokes only that user's refresh sessions", async () => {
    const { tx, service } = fixture();
    await service.complete(operator, record.id, "evidence-123");
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: subject.id },
        data: expect.objectContaining({ accountDeletedAt: expect.any(Date) }),
      }),
    );
    expect(tx.refreshSession.deleteMany).toHaveBeenCalledWith({
      where: { userId: subject.id },
    });
    expect(tx.accountDeletionRequest.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          completedBy: operator.id,
          evidenceRef: "evidence-123",
        }),
      }),
    );
  });
});
