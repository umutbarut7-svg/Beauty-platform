import { afterEach, describe, expect, it, vi } from "vitest";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";

const user = {
  id: "owner",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
  sessionId: "active-session",
} as const;

function fixture() {
  vi.stubEnv("ORZELL_WHATSAPP_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_WHATSAPP_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID", "101");
  vi.stubEnv("ORZELL_WHATSAPP_SYSTEM_TOKEN", "fixture-system-token");
  vi.stubEnv("ORZELL_META_GRAPH_VERSION", "v27.0");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const access = vi.fn().mockResolvedValue(undefined);
  const appointment = vi.fn();
  const session = vi.fn().mockResolvedValue({ id: user.sessionId });
  const reserve = vi
    .fn()
    .mockResolvedValue({ id: "operation", statusCode: null });
  const complete = vi.fn().mockResolvedValue(undefined);
  const audit = vi.fn().mockResolvedValue(undefined);
  const findReceipt = vi.fn();
  const findReceipts = vi.fn();
  const updateReceipt = vi.fn().mockResolvedValue({ count: 1 });
  const service = new WhatsAppBusinessService(
    { assertBusinessAccess: access } as never,
    {
      appointment: { findFirst: appointment },
      refreshSession: { findFirst: session },
      idempotencyRecord: {
        findUnique: findReceipt,
        findMany: findReceipts,
        updateMany: updateReceipt,
      },
    } as never,
    { reserve, complete } as never,
    { record: audit } as never,
  );
  return {
    findReceipt,
    findReceipts,
    updateReceipt,
    fetcher,
    access,
    appointment,
    session,
    reserve,
    complete,
    audit,
    service,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("WhatsApp Business account lookup", () => {
  it("reads only the configured pilot account and projects verified metadata", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({ id: "101", name: "Pilot salon", analytics: "unneeded" }),
    );
    await expect(f.service.account(user, "pilot")).resolves.toEqual({
      businessId: "pilot",
      account: { id: "101", name: "Pilot salon" },
    });
    expect(f.access).toHaveBeenCalledWith(user, "pilot", "settings:update");
    const [url, request] = f.fetcher.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://graph.facebook.com/v27.0/101?fields=id%2Cname",
    );
    expect(request).toMatchObject({
      method: "GET",
      redirect: "error",
      headers: { authorization: "Bearer fixture-system-token" },
    });
    expect(String(url)).not.toContain("fixture-system-token");
  });

  it("rejects another tenant, a disabled gate, and a foreign receipt", async () => {
    const f = fixture();
    await expect(f.service.account(user, "foreign")).rejects.toThrow(
      "unavailable",
    );
    vi.stubEnv("ORZELL_WHATSAPP_SYNC_ENABLED", "false");
    await expect(f.service.account(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
    expect(f.fetcher).not.toHaveBeenCalled();

    vi.stubEnv("ORZELL_WHATSAPP_SYNC_ENABLED", "true");
    f.fetcher.mockResolvedValueOnce(
      Response.json({ id: "102", name: "Foreign" }),
    );
    await expect(f.service.account(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
  });
});

function reminderFixture() {
  const f = fixture();
  vi.stubEnv("ORZELL_WHATSAPP_REMINDER_ENABLED", "true");
  vi.stubEnv("ORZELL_WHATSAPP_PHONE_NUMBER_ID", "765");
  vi.stubEnv("ORZELL_WHATSAPP_REMINDER_TEMPLATE", "appointment_notice");
  vi.stubEnv("ORZELL_WHATSAPP_REMINDER_TEMPLATE_LANGUAGE", "tr");
  f.appointment.mockResolvedValue({
    businessCustomer: {
      phone: "+905550001111",
      updatedAt: new Date("2026-12-01T00:00:00Z"),
      notificationPreferences: [
        { updatedAt: new Date("2026-12-02T00:00:00Z") },
      ],
    },
  });
  return f;
}

const template = {
  name: "appointment_notice",
  language: "tr",
  category: "UTILITY",
  status: "APPROVED",
};

describe("WhatsApp approved booking reminder", () => {
  it("uses the configured utility template and current business-scoped consent without exposing the receiver", async () => {
    const f = reminderFixture();
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [template] }));
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        messaging_product: "whatsapp",
        messages: [
          {
            id: "wamid.fixture",
            message_status: "held_for_quality_assessment",
          },
        ],
      }),
    );
    const receipt = {
      businessId: "pilot",
      appointmentId: "appointment",
      messageId: "wamid.fixture",
      status: "HELD",
    };
    await expect(
      f.service.sendBookingReminder(user, "pilot", "appointment", true),
    ).resolves.toEqual(receipt);
    expect(f.access).toHaveBeenCalledTimes(2);
    expect(f.access).toHaveBeenCalledWith(user, "pilot", "notification:send");
    expect(f.appointment).toHaveBeenCalledTimes(2);
    expect(f.appointment).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "appointment",
          businessId: "pilot",
          status: "CONFIRMED",
        }),
        select: {
          businessCustomer: {
            select: expect.objectContaining({
              notificationPreferences: {
                where: {
                  businessId: "pilot",
                  channel: "WHATSAPP",
                  category: "BOOKING_REMINDER",
                  transactionalEnabled: true,
                },
                select: { updatedAt: true },
                take: 1,
              },
            }),
          },
        },
      }),
    );
    expect(f.reserve).toHaveBeenCalledWith(
      {
        businessId: "pilot",
        actorId: "pilot",
        operation: "WHATSAPP_BOOKING_REMINDER_V1",
      },
      "whatsapp-booking:appointment",
      expect.any(String),
    );
    const [sendUrl, request] = f.fetcher.mock.calls[1]!;
    expect(String(sendUrl)).toBe(
      "https://graph.facebook.com/v27.0/765/messages",
    );
    expect(JSON.parse(String(request?.body))).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: "905550001111",
      type: "template",
      template: { name: "appointment_notice", language: { code: "tr" } },
    });
    expect(f.complete).toHaveBeenCalledWith("operation", 201, receipt);
    expect(JSON.stringify(f.audit.mock.calls)).not.toContain("905550001111");
  });

  it("fails closed on missing approval or consent, and rechecks after the provider template read", async () => {
    const f = reminderFixture();
    await expect(
      f.service.sendBookingReminder(user, "pilot", "appointment", false),
    ).rejects.toThrow("approval");
    await expect(
      f.service.sendBookingReminder(user, "foreign", "appointment", true),
    ).rejects.toThrow("unavailable");
    f.appointment.mockResolvedValueOnce(null);
    await expect(
      f.service.sendBookingReminder(user, "pilot", "appointment", true),
    ).rejects.toThrow("opt-in");
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.reserve).not.toHaveBeenCalled();
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [template] }));
    f.appointment
      .mockResolvedValueOnce({
        businessCustomer: {
          phone: "+905550001111",
          updatedAt: new Date("2026-12-01T00:00:00Z"),
          notificationPreferences: [
            { updatedAt: new Date("2026-12-02T00:00:00Z") },
          ],
        },
      })
      .mockResolvedValueOnce(null);
    await expect(
      f.service.sendBookingReminder(user, "pilot", "appointment", true),
    ).rejects.toThrow("opt-in");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(f.complete).not.toHaveBeenCalled();
  });

  it("rejects unapproved templates and does not resend a reserved ambiguous attempt", async () => {
    const f = reminderFixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({ data: [{ ...template, status: "PENDING" }] }),
    );
    await expect(
      f.service.sendBookingReminder(user, "pilot", "appointment", true),
    ).rejects.toThrow("unavailable");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    f.reserve.mockRejectedValueOnce(
      new Error("The original request has not completed"),
    );
    await expect(
      f.service.sendBookingReminder(user, "pilot", "appointment", true),
    ).rejects.toThrow("original request");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
    expect(f.complete).not.toHaveBeenCalled();
  });
});

describe("durable WhatsApp reminder delivery", () => {
  const accepted = {
    businessId: "pilot",
    appointmentId: "appointment",
    messageId: "wamid.fixture",
    status: "ACCEPTED",
  };
  const delivery = {
    messageId: "wamid.fixture",
    status: "DELIVERED",
    at: "2026-12-13T00:00:00.000Z",
  } as const;

  it("updates only the exact persisted tenant/message receipt, with compare-and-set", async () => {
    const f = reminderFixture();
    f.findReceipts.mockResolvedValue([{ id: "persisted", response: accepted }]);
    await f.service.recordDelivery("pilot", delivery);
    expect(f.findReceipts).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId: "pilot",
          actorId: "pilot",
          operation: "WHATSAPP_BOOKING_REMINDER_V1",
          statusCode: 201,
          response: { path: ["messageId"], equals: "wamid.fixture" },
        },
      }),
    );
    expect(f.updateReceipt).toHaveBeenCalledWith({
      where: {
        id: "persisted",
        businessId: "pilot",
        operation: "WHATSAPP_BOOKING_REMINDER_V1",
        response: { equals: accepted },
      },
      data: {
        response: {
          ...accepted,
          deliveryStatus: "DELIVERED",
          deliveryUpdatedAt: delivery.at,
        },
      },
    });
  });

  it("ignores unknown, foreign, replayed and regressive statuses", async () => {
    const f = reminderFixture();
    f.findReceipts
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "foreign", response: { ...accepted, businessId: "other" } },
      ])
      .mockResolvedValue([
        {
          id: "persisted",
          response: {
            ...accepted,
            deliveryStatus: "DELIVERED",
            deliveryUpdatedAt: delivery.at,
          },
        },
      ]);
    await f.service.recordDelivery("pilot", delivery);
    await f.service.recordDelivery("pilot", delivery);
    await f.service.recordDelivery("pilot", delivery);
    await f.service.recordDelivery("pilot", { ...delivery, status: "FAILED" });
    expect(f.updateReceipt).not.toHaveBeenCalled();
  });

  it("returns provider acceptance separately from confirmed delivery without publishing message IDs", async () => {
    const f = reminderFixture();
    f.findReceipt.mockResolvedValue({ statusCode: 201, response: accepted });
    await expect(
      f.service.reminderDelivery(user, "pilot", "appointment"),
    ).resolves.toEqual({
      businessId: "pilot",
      appointmentId: "appointment",
      status: "ACCEPTED",
      deliveryStatus: null,
      deliveryUpdatedAt: null,
    });
  });
});
