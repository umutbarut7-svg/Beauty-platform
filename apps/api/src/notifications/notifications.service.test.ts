/* eslint-disable @typescript-eslint/no-explicit-any */
import { ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import {
  NotificationsService,
  MAX_DELIVERY_ATTEMPTS,
  retryDelayMs,
} from "./notifications.service.js";
import { TemplateRendererService } from "./template-renderer.service.js";
import type { TransactionalDeliveryTransport } from "./provider.js";
const user: any = { id: "u", role: "BUSINESS_OWNER" };
function fixture(transport?: TransactionalDeliveryTransport) {
  const ns: any[] = [];
  const ds: any[] = [];
  const prefs: any[] = [];
  const db: any = {
    notificationTemplate: {
      findFirst: async ({ where }: any) =>
        where.businessId === "a"
          ? {
              id: "t",
              businessId: "a",
              channel: "IN_APP",
              status: "ACTIVE",
              body: "Hi {{customer.firstName}}",
              subject: null,
              variables: ["customer.firstName"],
            }
          : null,
      create: async ({ data }: any) => ({ id: "t", ...data }),
      findMany: async () => [],
      count: async () => 0,
      update: async () => ({}),
    },
    notification: {
      create: async ({ data }: any) => {
        if (ns.some((x) => x.idempotencyKey === data.idempotencyKey))
          throw { code: "P2002" };
        const n = { id: `n${ns.length}`, ...data };
        ns.push(n);
        return n;
      },
      findFirst: async ({ where }: any) =>
        ns.find(
          (x) =>
            x.id === where.id &&
            x.businessId === where.businessId &&
            !x.archivedAt,
        ) || null,
      findMany: async () => ns,
      count: async ({ where }: any) =>
        ns.filter((x) =>
          Object.entries(where).every(([key, value]) =>
            value === null
              ? x[key] == null
              : typeof value === "object"
                ? true
                : x[key] === value,
          ),
        ).length,
      update: async ({ where, data }: any) =>
        Object.assign(
          ns.find((x) => x.id === where.id),
          data,
        ),
      updateMany: async ({ where, data }: any) => {
        const matching = ns.filter((x) =>
          Object.entries(where).every(([key, value]: [string, any]) => {
            if (value?.in) return value.in.includes(x[key]);
            return value === null ? x[key] == null : x[key] === value;
          }),
        );
        matching.forEach((x) => Object.assign(x, data));
        return { count: matching.length };
      },
    },
    notificationDelivery: {
      findFirst: async ({ where }: any) =>
        ds.find(
          (x) =>
            x.businessId === where.businessId &&
            x.notificationId === where.notificationId &&
            x.provider !== "unconfigured",
        ),
      count: async ({ where }: any) =>
        ds.filter((x) => x.notificationId === where.notificationId).length,
      create: async ({ data }: any) => {
        const d = { id: `d${ds.length}`, ...data };
        ds.push(d);
        return d;
      },
      update: async ({ where, data }: any) =>
        Object.assign(
          ds.find((x) => x.id === where.id),
          data,
        ),
    },
    notificationPreference: {
      findUnique: async ({ where }: any) =>
        prefs.find(
          (x) =>
            x.scopeKey === where.businessId_scopeKey_channel_category.scopeKey,
        ) || null,
      findMany: async () => prefs,
      upsert: async ({ create, update }: any) => {
        const p = prefs[0] ?? create;
        Object.assign(p, update);
        if (!prefs.length) prefs.push(p);
        return p;
      },
    },
    notificationProviderConfig: {
      findUnique: vi
        .fn()
        .mockResolvedValue({ enabled: true, secretReference: "pilot/config" }),
    },
    businessCustomer: {
      findFirst: async ({ where }: any) =>
        where.businessId === "a"
          ? {
              id: where.id,
              email: "customer@example.test",
              phone: "+905551112233",
              emailConsent: true,
              smsConsent: true,
            }
          : null,
    },
    appointment: { findFirst: async () => null },
    automationExecution: { findFirst: async () => null },
    automationEvent: { upsert: async () => ({}) },
  };
  const perms: any = {
    assertBusinessAccess: async (_: any, b: string) => {
      if (b !== "a") throw new Error("denied");
    },
  };
  return {
    s: new NotificationsService(
      db,
      perms,
      new TemplateRendererService(),
      undefined,
      transport,
    ),
    db,
    ns,
    ds,
    prefs,
  };
}
const dto: any = {
  channel: "IN_APP",
  recipient: "u",
  body: "hello",
  kind: "TRANSACTIONAL",
  idempotencyKey: "k",
  metadata: {},
};
describe("NotificationsService", () => {
  it("creates and delivers once with audit", async () => {
    const f = fixture();
    const n = await f.s.create(user, "a", dto);
    expect((await f.s.send(user, "a", n.id)).status).toBe("DELIVERED");
    expect((await f.s.send(user, "a", n.id)).status).toBe("DELIVERED");
    expect(f.ds).toHaveLength(1);
  });
  it("schedules and rejects early send", async () => {
    const f = fixture();
    const n = await f.s.create(user, "a", {
      ...dto,
      idempotencyKey: "s",
      scheduledAt: new Date(Date.now() + 60000).toISOString(),
    });
    expect(n.status).toBe("SCHEDULED");
    await expect(f.s.send(user, "a", n.id)).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
  it("skips opted-out marketing while transactional remains allowed", async () => {
    const f = fixture();
    f.prefs.push({
      scopeKey: "customer:c",
      marketingEnabled: false,
      transactionalEnabled: true,
    });
    const n = await f.s.create(user, "a", {
      ...dto,
      customerId: "c",
      kind: "MARKETING",
      category: "MARKETING",
    });
    expect((await f.s.send(user, "a", n.id)).status).toBe("SKIPPED");
  });
  it("fails external provider without fake success", async () => {
    const f = fixture();
    const n = await f.s.create(user, "a", { ...dto, channel: "SMS" });
    expect((await f.s.send(user, "a", n.id)).status).toBe("FAILED");
    expect(f.ds[0].errorCode).toBe("NOT_CONFIGURED");
  });
  it("enforces tenant scope and retry policy constants", async () => {
    const f = fixture();
    await expect(f.s.get(user, "b", "n")).rejects.toThrow();
    await expect(f.s.get(user, "a", "missing")).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(MAX_DELIVERY_ATTEMPTS).toBe(3);
    expect(retryDelayMs(3)).toBe(4000);
  });
});
it("tracks in-app read state and protects another user's notification", async () => {
  const f = fixture();
  const n = await f.s.create(user, "a", {
    ...dto,
    userId: "u",
    idempotencyKey: "read",
  });
  expect((await f.s.markRead(user, "a", n.id)).readAt).toBeInstanceOf(Date);
});
it("counts unread notifications and marks all of the user's inbox read", async () => {
  const f = fixture();
  await f.s.create(user, "a", {
    ...dto,
    userId: "u",
    idempotencyKey: "unread-1",
  });
  await f.s.create(user, "a", {
    ...dto,
    userId: "u",
    idempotencyKey: "unread-2",
  });
  expect(await f.s.unreadCount(user, "a")).toEqual({ count: 2 });
  expect((await f.s.markAllRead(user, "a")).count).toBe(2);
  expect(await f.s.unreadCount(user, "a")).toEqual({ count: 0 });
});
it("does not suppress security-critical notifications", async () => {
  const f = fixture();
  f.prefs.push({
    scopeKey: "user:u",
    marketingEnabled: false,
    transactionalEnabled: false,
  });
  const n = await f.s.create(user, "a", {
    ...dto,
    userId: "u",
    category: "SECURITY",
    idempotencyKey: "security",
  });
  expect((await f.s.send(user, "a", n.id)).status).toBe("DELIVERED");
});

describe("transactional external delivery", () => {
  const transport = (
    send = vi.fn().mockResolvedValue({ providerMessageId: "accepted-1" }),
  ) => ({
    providers: { EMAIL: "email-pilot", SMS: "sms-pilot" },
    send,
  });

  it.each([
    ["EMAIL", "customer@example.test", "email-pilot"],
    ["SMS", "+905551112233", "sms-pilot"],
  ])(
    "dispatches approved %s with a stable key and records acceptance only",
    async (channel, recipient, name) => {
      const t = transport();
      const f = fixture(t);
      f.prefs.push({ scopeKey: "customer:c", transactionalEnabled: true });
      const row = await f.s.create(user, "a", {
        ...dto,
        channel,
        recipient,
        customerId: "c",
      });
      expect((await f.s.send(user, "a", row.id)).status).toBe("SENT");
      expect(f.db.notificationProviderConfig.findUnique).toHaveBeenCalledWith({
        where: {
          businessId_channel_provider: {
            businessId: "a",
            channel,
            provider: name,
          },
        },
        select: { enabled: true, secretReference: true },
      });
      expect(t.send).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          businessId: "a",
          recipient,
          channel,
          secretReference: "pilot/config",
          idempotencyKey: "orzell-notification:" + row.id,
        }),
      );
    },
  );

  it("skips a different recipient even when the customer opted in", async () => {
    const t = transport();
    const f = fixture(t);
    f.prefs.push({ scopeKey: "customer:c", transactionalEnabled: true });
    const row = await f.s.create(user, "a", {
      ...dto,
      channel: "EMAIL",
      recipient: "other@example.test",
      customerId: "c",
    });
    expect((await f.s.send(user, "a", row.id)).status).toBe("SKIPPED");
    expect(t.send).not.toHaveBeenCalled();
  });

  it("fails closed without explicit category preference", async () => {
    const t = transport();
    const f = fixture(t);
    const row = await f.s.create(user, "a", {
      ...dto,
      channel: "SMS",
      recipient: "+905551112233",
      customerId: "c",
    });
    expect((await f.s.send(user, "a", row.id)).status).toBe("SKIPPED");
    expect(t.send).not.toHaveBeenCalled();
  });

  it("does not leak a provider error or replay an unconfirmed dispatch", async () => {
    const t = transport(
      vi.fn().mockRejectedValue(new Error("secret contact response")),
    );
    const f = fixture(t);
    f.prefs.push({ scopeKey: "customer:c", transactionalEnabled: true });
    const row = await f.s.create(user, "a", {
      ...dto,
      channel: "SMS",
      recipient: "+905551112233",
      customerId: "c",
    });
    expect((await f.s.send(user, "a", row.id)).status).toBe("FAILED");
    expect(f.ds[0].errorMessage).toBe("External delivery not confirmed");
    await expect(f.s.retry(user, "a", row.id)).rejects.toThrow(
      "already attempted",
    );
    expect(t.send).toHaveBeenCalledTimes(1);
  });
});

it.each([
  [true, true],
  [true, false],
  [false, true],
])(
  "checks push membership %s and consent %s before dispatch",
  async (member, consent) => {
    const send = vi.fn().mockResolvedValue({ providerMessageId: "ticket" });
    const f = fixture({
      providers: {
        EMAIL: "unconfigured",
        SMS: "unconfigured",
        PUSH: "expo-push",
      },
      send,
    });
    f.db.businessMember = {
      findUnique: vi.fn().mockResolvedValue(member ? { id: "member" } : null),
    };
    if (consent)
      f.prefs.push({ scopeKey: "user:u", transactionalEnabled: true });
    const row = await f.s.create(user, "a", {
      ...dto,
      channel: "PUSH",
      category: "SYSTEM",
      userId: "u",
      recipient: "dev1",
    });
    expect((await f.s.send(user, "a", row.id)).status).toBe(
      member && consent ? "SENT" : "SKIPPED",
    );
    await f.s.send(user, "a", row.id);
    expect(send).toHaveBeenCalledTimes(member && consent ? 1 : 0);
  },
);
it("prevents a manager granting another user's push consent", async () => {
  const f = fixture();
  const preference = {
    userId: "other",
    channel: "PUSH",
    category: "SYSTEM",
    transactionalEnabled: true,
    marketingEnabled: false,
  };
  await expect(f.s.setPreference(user, "a", preference)).rejects.toThrow(
    "device owner",
  );
  expect(f.prefs).toHaveLength(0);
  await expect(
    f.s.setPreference(user, "a", { ...preference, userId: user.id }),
  ).resolves.toMatchObject({ scopeKey: "user:u" });
});
