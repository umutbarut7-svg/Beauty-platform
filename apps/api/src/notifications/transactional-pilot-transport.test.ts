import { describe, expect, it, vi } from "vitest";
import { createTransactionalPilotTransport } from "./transactional-pilot-transport.js";

const account = "AC" + "1".repeat(32);
const messageSid = "SM" + "2".repeat(32);
const username = "SK" + "3".repeat(32);
const env = {
  ORZELL_RESEND_PILOT_ENABLED: "true",
  ORZELL_RESEND_PILOT_BUSINESS_ID: "salon-a",
  ORZELL_RESEND_SECRET_REF: "email-pilot-a",
  ORZELL_RESEND_API_KEY: "re_" + "a".repeat(20),
  ORZELL_RESEND_FROM: "bookings@example.test",
  ORZELL_TWILIO_SMS_PILOT_ENABLED: "true",
  ORZELL_TWILIO_SMS_PILOT_BUSINESS_ID: "salon-b",
  ORZELL_TWILIO_SMS_SECRET_REF: "sms-pilot-b",
  ORZELL_TWILIO_ACCOUNT_SID: account,
  ORZELL_TWILIO_API_KEY_SID: username,
  ORZELL_TWILIO_API_KEY_SECRET: "b".repeat(32),
  ORZELL_TWILIO_SMS_FROM: "+905558889900",
};
const emailMessage = {
  businessId: "salon-a",
  channel: "EMAIL" as const,
  secretReference: "email-pilot-a",
  recipient: "customer@example.test",
  subject: "Randevu onayı",
  body: "Randevunuz planlandı.",
  idempotencyKey: "orzell-notification:notice",
  notificationId: "notice",
};
const smsMessage = {
  ...emailMessage,
  businessId: "salon-b",
  channel: "SMS" as const,
  secretReference: "sms-pilot-b",
  recipient: "+905550000001",
};
describe("transactional pilot adapters", () => {
  it("keeps adapters off with missing operator configuration and rejects mismatched scopes", async () => {
    const request = vi.fn<typeof fetch>();
    expect(createTransactionalPilotTransport({}, request).providers).toEqual({
      EMAIL: "unconfigured",
      SMS: "unconfigured",
    });
    const transport = createTransactionalPilotTransport(env, request);
    await expect(
      transport.send({ ...emailMessage, businessId: "salon-b" }),
    ).rejects.toThrow("invalid");
    await expect(
      transport.send({ ...emailMessage, secretReference: "sms-pilot-b" }),
    ).rejects.toThrow("invalid");
    await expect(
      transport.send({
        ...smsMessage,
        idempotencyKey: "orzell-notification:another",
      }),
    ).rejects.toThrow("invalid");
    expect(request).not.toHaveBeenCalled();
  });

  it("posts one plain-text email to the fixed Resend endpoint with stable idempotency key", async () => {
    const receipt = "b1c82cd1-f197-4927-b6f9-a053c66bbca1";
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: receipt }));
    const result = await createTransactionalPilotTransport(env, request).send(
      emailMessage,
    );
    expect(result).toEqual({ providerMessageId: receipt });
    expect(request).toHaveBeenCalledOnce();
    expect(request).toHaveBeenCalledWith(
      "https://api.resend.com/emails",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: {
          authorization: "Bearer " + env.ORZELL_RESEND_API_KEY,
          "content-type": "application/json",
          "idempotency-key": emailMessage.idempotencyKey,
        },
        body: JSON.stringify({
          from: env.ORZELL_RESEND_FROM,
          to: [emailMessage.recipient],
          subject: emailMessage.subject,
          text: emailMessage.body,
        }),
      }),
    );
  });

  it("posts one Twilio SMS and rejects a receipt belonging to a different tenant's account", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            sid: messageSid,
            account_sid: account,
            to: smsMessage.recipient,
            status: "queued",
          },
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          {
            sid: messageSid,
            account_sid: "AC" + "4".repeat(32),
            to: smsMessage.recipient,
            status: "queued",
          },
          { status: 201 },
        ),
      );
    const transport = createTransactionalPilotTransport(env, request);
    await expect(transport.send(smsMessage)).resolves.toEqual({
      providerMessageId: messageSid,
    });
    const [url, init] = request.mock.calls[0]!;
    expect(url).toBe(
      `https://api.twilio.com/2010-04-01/Accounts/${account}/Messages.json`,
    );
    expect(init?.redirect).toBe("error");
    expect(new URLSearchParams(init?.body as URLSearchParams).get("To")).toBe(
      smsMessage.recipient,
    );
    await expect(transport.send(smsMessage)).rejects.toThrow(
      "Provider acceptance unavailable",
    );
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("sanitizes provider errors and never retries uncertain requests", async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error(env.ORZELL_RESEND_API_KEY));
    await expect(
      createTransactionalPilotTransport(env, request).send(emailMessage),
    ).rejects.toThrow(/^Provider acceptance unavailable$/);
    expect(request).toHaveBeenCalledOnce();
  });
});

it("pins Expo to the selected operator device and suppresses customer content", async () => {
  const config = {
    ORZELL_EXPO_PUSH_PILOT_ENABLED: "true",
    ORZELL_EXPO_PUSH_PILOT_BUSINESS_ID: "salon-a",
    ORZELL_EXPO_PUSH_PILOT_USER_ID: "staff",
    ORZELL_EXPO_PUSH_PILOT_TOKEN_HASH: "a".repeat(64),
    ORZELL_EXPO_PUSH_ACCESS_TOKEN: "x".repeat(28),
    ORZELL_EXPO_PUSH_SECRET_REF: "test-push",
  };
  const id = "12345678-1234-1234-1234-123456789012";
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ data: [{ status: "ok", id }] }))
    .mockResolvedValueOnce(
      Response.json({ data: [{ status: "error", message: "secret" }] }),
    );
  const devices = {
    pilotToken: vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValue("ExpoPushToken[syntheticDevice01234]"),
  };
  const push = createTransactionalPilotTransport(config, request, devices);
  const msg = {
    ...emailMessage,
    channel: "PUSH" as const,
    userId: "staff",
    secretReference: "test-push",
    recipient: "dev1",
  };
  await expect(push.send({ ...msg, userId: "other" })).rejects.toThrow();
  await expect(push.send(msg)).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  await expect(push.send(msg)).resolves.toEqual({ providerMessageId: id });
  expect(devices.pilotToken).toHaveBeenCalledWith(
    "salon-a",
    "staff",
    "dev1",
    "a".repeat(64),
  );
  expect(request.mock.calls[0]?.[1]?.body).not.toContain(msg.body);
  await expect(push.send(msg)).rejects.toThrow(
    "Provider acceptance unavailable",
  );
});
it("rejects contradictory email and SMS receipts", async () => {
  const request = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      Response.json({
        id: "12345678-1234-1234-1234-123456789012",
        error: "failed",
      }),
    );
  const transport = createTransactionalPilotTransport(env, request);
  await expect(transport.send(emailMessage)).rejects.toThrow(
    "Provider acceptance unavailable",
  );
  for (const fields of [
    { status: ["queued"] },
    { error_code: 1 },
    { from: "+905551111111" },
  ]) {
    request.mockResolvedValueOnce(
      Response.json(
        {
          sid: messageSid,
          account_sid: account,
          to: smsMessage.recipient,
          status: "queued",
          ...fields,
        },
        { status: 201 },
      ),
    );
    await expect(transport.send(smsMessage)).rejects.toThrow(
      "Provider acceptance unavailable",
    );
  }
});
