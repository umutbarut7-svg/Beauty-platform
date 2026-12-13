import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PermissionsService } from "../auth/permissions.service.js";
import type { PrismaService } from "../database/prisma.service.js";
import { WhatsAppInboxService } from "./whatsapp-inbox.service.js";

const user = {
  id: "customer-user",
  email: "customer@example.invalid",
  role: "CUSTOMER",
  sessionId: "session",
} as const;
const businessId = "pilot";
const profile = {
  id: "profile",
  userCustomerId: "linked-customer",
  phone: "+905551234567",
};

function fixture() {
  const tx = {
    customer: {
      findUnique: vi.fn().mockResolvedValue({ id: profile.userCustomerId }),
    },
    refreshSession: { findFirst: vi.fn().mockResolvedValue({ id: "session" }) },
    businessCustomer: {
      findMany: vi.fn().mockResolvedValue([profile]),
      findFirst: vi.fn(),
    },
    whatsAppInboxConsent: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn(),
      updateMany: vi.fn(),
    },
    whatsAppInboxMessage: { createMany: vi.fn(), findMany: vi.fn() },
  };
  const db = { ...tx, $transaction: vi.fn((callback) => callback(tx)) };
  const permissions = { assertBusinessAccess: vi.fn() };
  return {
    service: new WhatsAppInboxService(
      db as unknown as PrismaService,
      permissions as unknown as PermissionsService,
    ),
    tx,
    permissions,
  };
}

describe("pilot WhatsApp inbox", () => {
  beforeEach(() => {
    vi.stubEnv("ORZELL_WHATSAPP_INBOX_ENABLED", "true");
    vi.stubEnv("ORZELL_WHATSAPP_WEBHOOK_ENABLED", "true");
    vi.stubEnv("ORZELL_WHATSAPP_PILOT_BUSINESS_ID", businessId);
    vi.stubEnv("ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID", "123");
    vi.stubEnv("ORZELL_WHATSAPP_PHONE_NUMBER_ID", "456");
    vi.stubEnv("ORZELL_WHATSAPP_WEBHOOK_APP_SECRET", "a".repeat(32));
    vi.stubEnv("ORZELL_WHATSAPP_WEBHOOK_VERIFY_TOKEN", "b".repeat(32));
    vi.stubEnv("ORZELL_WHATSAPP_INBOX_ENCRYPTION_KEY", "c".repeat(64));
    vi.stubEnv("ORZELL_WHATSAPP_INBOX_RETENTION_HOURS", "48");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("requires the signed sender to prove the one-time challenge before storing encrypted messages", async () => {
    const { service, tx, permissions } = fixture();
    const pending = await service.setConsent(user, businessId, true);
    expect(pending.status).toBe("PENDING");
    expect(pending.verificationText).toMatch(/^ORZELL /);
    const grant = tx.whatsAppInboxConsent.upsert.mock.calls[0]![0].create;
    expect(grant.revision).not.toContain(pending.verificationText);
    tx.businessCustomer.findFirst.mockResolvedValue({
      ...profile,
      whatsappInboxConsent: grant,
    });
    const event = {
      messageId: "wamid.fixture",
      from: profile.phone,
      body: "Merhaba",
      at: new Date(Date.now() - 1000),
    };
    await service.receive(businessId, event);
    expect(tx.whatsAppInboxMessage.createMany).not.toHaveBeenCalled();
    await service.receive(businessId, {
      ...event,
      body: pending.verificationText!,
    });
    expect(tx.whatsAppInboxConsent.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          businessId,
          customerId: profile.id,
          revision: grant.revision,
          revokedAt: null,
        }),
        data: { verifiedAt: expect.any(Date) },
      }),
    );
    expect(tx.whatsAppInboxMessage.createMany).not.toHaveBeenCalled();

    const verified = { ...grant, verifiedAt: new Date(Date.now() - 2000) };
    const customer = { ...profile, whatsappInboxConsent: verified };
    tx.businessCustomer.findFirst.mockResolvedValue(customer);
    await service.receive(businessId, event);
    const write = tx.whatsAppInboxMessage.createMany.mock.calls[0]![0];
    expect(write.skipDuplicates).toBe(true);
    expect(write.data[0]).toMatchObject({
      businessId,
      customerId: profile.id,
      expiresAt: new Date(event.at.getTime() + 48 * 3600_000),
    });
    expect(JSON.stringify(write)).not.toContain(event.body);
    expect(JSON.stringify(write)).not.toContain(event.from);
    expect(JSON.stringify(write)).not.toContain(event.messageId);
    tx.whatsAppInboxMessage.findMany.mockResolvedValue([
      { ...write.data[0], id: "item", customer },
    ]);
    await expect(service.list(user, businessId)).resolves.toEqual({
      items: [
        {
          id: "item",
          customerId: profile.id,
          body: event.body,
          receivedAt: event.at.toISOString(),
        },
      ],
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      businessId,
      "customer:read",
    );
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      user,
      businessId,
      "notification:read",
    );

    const revoked = { ...verified, revokedAt: new Date() };
    tx.whatsAppInboxMessage.findMany.mockResolvedValue([
      {
        ...write.data[0],
        id: "item",
        customer: { ...customer, whatsappInboxConsent: revoked },
      },
    ]);
    await expect(service.list(user, businessId)).resolves.toEqual({
      items: [],
    });
    vi.stubEnv("ORZELL_WHATSAPP_INBOX_ENABLED", "false");
    vi.stubEnv("ORZELL_WHATSAPP_INBOX_ENCRYPTION_KEY", "");
    await expect(service.setConsent(user, businessId, false)).resolves.toEqual({
      status: "DISABLED",
    });
    expect(tx.whatsAppInboxConsent.updateMany).toHaveBeenLastCalledWith({
      where: {
        businessId,
        linkedCustomer: profile.userCustomerId,
        customer: { userCustomerId: profile.userCustomerId },
        revokedAt: null,
      },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it("rejects cross-tenant access and fails closed for a revoked session or ambiguous customer identity", async () => {
    const { service, tx } = fixture();
    await expect(service.setConsent(user, "other", true)).rejects.toMatchObject(
      { status: 404 },
    );
    tx.refreshSession.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.setConsent(user, businessId, true),
    ).rejects.toMatchObject({ status: 403 });
    tx.businessCustomer.findMany.mockResolvedValueOnce([profile, profile]);
    await expect(
      service.setConsent(user, businessId, true),
    ).rejects.toMatchObject({ status: 404 });
    expect(tx.whatsAppInboxConsent.upsert).not.toHaveBeenCalled();
  });
});
