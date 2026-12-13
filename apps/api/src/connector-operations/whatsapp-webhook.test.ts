import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { Test } from "@nestjs/testing";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { WhatsAppWebhookController } from "./whatsapp-business.controller.js";
import { WhatsAppInboxService } from "./whatsapp-inbox.service.js";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";
import {
  verifyWhatsappChallenge,
  verifyWhatsappWebhooks,
  whatsappWebhookConfig,
} from "./whatsapp-webhook.js";

const config = whatsappWebhookConfig({
  ORZELL_WHATSAPP_WEBHOOK_ENABLED: "true",
  ORZELL_WHATSAPP_PILOT_BUSINESS_ID: "pilot",
  ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID: "101",
  ORZELL_WHATSAPP_PHONE_NUMBER_ID: "765",
  ORZELL_WHATSAPP_WEBHOOK_APP_SECRET: "a".repeat(32),
  ORZELL_WHATSAPP_WEBHOOK_VERIFY_TOKEN: "b".repeat(43),
});

function bytes(accountId = "101", senderId = "765") {
  return Buffer.from(
    JSON.stringify(
      {
        object: "whatsapp_business_account",
        entry: [
          {
            id: accountId,
            changes: [
              {
                field: "messages",
                value: {
                  messaging_product: "whatsapp",
                  metadata: { phone_number_id: senderId },
                  contacts: [{ wa_id: "905550001111" }],
                  messages: [
                    {
                      id: "wamid.inbound",
                      from: "905550001111",
                      timestamp: "1797124950",
                      type: "text",
                      text: { body: "private content" },
                    },
                    {
                      id: "wamid.image",
                      from: "905550001111",
                      timestamp: "1797124950",
                      type: "image",
                    },
                  ],
                  statuses: [
                    {
                      id: "wamid.fixture",
                      status: "delivered",
                      timestamp: "1797124950",
                      recipient_id: "905550001111",
                    },
                    {
                      id: "wamid.fixture",
                      status: "sent",
                      timestamp: "1797124940",
                    },
                  ],
                },
              },
            ],
          },
        ],
      },
      null,
      2,
    ),
  );
}

function sign(raw: Buffer) {
  return (
    "sha256=" + createHmac("sha256", config.appSecret).update(raw).digest("hex")
  );
}

describe("WhatsApp signed delivery events", () => {
  it("checks the provider challenge and requires exact registered token and mode", () => {
    expect(
      verifyWhatsappChallenge(config, "subscribe", config.verifyToken, "12345"),
    ).toBe("12345");
    expect(() =>
      verifyWhatsappChallenge(config, "subscribe", "c".repeat(43), "12345"),
    ).toThrow("authorization");
    expect(() =>
      verifyWhatsappChallenge(
        config,
        "unsubscribe",
        config.verifyToken,
        "12345",
      ),
    ).toThrow("authorization");
  });

  it("verifies the unmodified raw bytes and projects only monotonic delivery metadata", () => {
    const raw = bytes();
    const result = verifyWhatsappWebhooks(config, raw, sign(raw));
    expect(result).toEqual([
      {
        messageId: "wamid.fixture",
        status: "DELIVERED",
        at: new Date(1797124950 * 1000).toISOString(),
      },
    ]);
    expect(JSON.stringify(result)).not.toContain("905550001111");
    expect(JSON.stringify(result)).not.toContain("private content");

    const reformatted = Buffer.from(
      JSON.stringify(JSON.parse(raw.toString("utf8"))),
    );
    expect(() =>
      verifyWhatsappWebhooks(config, reformatted, sign(raw)),
    ).toThrow("authorization");
    expect(() => verifyWhatsappWebhooks(config, undefined, sign(raw))).toThrow(
      "authorization",
    );
  });

  it("projects bounded inbound text only when explicitly requested from the authorized pilot sender", () => {
    const raw = bytes();
    const events: Parameters<typeof verifyWhatsappWebhooks>[3] = [];
    verifyWhatsappWebhooks(config, raw, sign(raw), events);
    expect(events).toEqual([
      {
        messageId: "wamid.inbound",
        from: "+905550001111",
        body: "private content",
        at: new Date(1797124950 * 1000),
      },
    ]);
    for (const other of [bytes("999", "765"), bytes("101", "999")]) {
      const rejected: Parameters<typeof verifyWhatsappWebhooks>[3] = [];
      verifyWhatsappWebhooks(config, other, sign(other), rejected);
      expect(rejected).toEqual([]);
    }
  });

  it("rejects cross-sender and cross-WABA callbacks without projecting their statuses", () => {
    for (const raw of [bytes("999", "765"), bytes("101", "999")]) {
      expect(verifyWhatsappWebhooks(config, raw, sign(raw))).toEqual([]);
    }
  });
});

it("captures Fastify request bytes and accepts the real provider verification flow", async () => {
  vi.stubEnv("ORZELL_WHATSAPP_WEBHOOK_ENABLED", "true");
  vi.stubEnv("ORZELL_WHATSAPP_PILOT_BUSINESS_ID", config.businessId);
  vi.stubEnv("ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID", config.accountId);
  vi.stubEnv("ORZELL_WHATSAPP_PHONE_NUMBER_ID", config.senderId);
  vi.stubEnv("ORZELL_WHATSAPP_WEBHOOK_APP_SECRET", config.appSecret);
  vi.stubEnv("ORZELL_WHATSAPP_WEBHOOK_VERIFY_TOKEN", config.verifyToken);
  const recordDelivery = vi.fn();
  const module = await Test.createTestingModule({
    controllers: [WhatsAppWebhookController],
    providers: [
      { provide: WhatsAppBusinessService, useValue: { recordDelivery } },
      { provide: WhatsAppInboxService, useValue: {} },
    ],
  }).compile();
  const app = module.createNestApplication<NestFastifyApplication>(
    new FastifyAdapter(),
    { rawBody: true },
  );
  try {
    await app.init();
    const endpoint = "/connector-webhooks/whatsapp";
    const challenge = await app.inject({
      method: "GET",
      url:
        endpoint +
        "?hub.mode=subscribe&hub.verify_token=" +
        config.verifyToken +
        "&hub.challenge=12345",
    });
    expect(challenge.statusCode).toBe(200);
    expect(challenge.body).toBe("12345");
    const raw = bytes();
    const response = await app.inject({
      method: "POST",
      url: endpoint,
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sign(raw),
      },
      payload: raw,
    });
    expect(response.statusCode).toBe(200);
    expect(recordDelivery).toHaveBeenCalledExactlyOnceWith(
      "pilot",
      expect.objectContaining({
        messageId: "wamid.fixture",
        status: "DELIVERED",
      }),
    );
    const tampered = await app.inject({
      method: "POST",
      url: endpoint,
      headers: {
        "content-type": "application/json",
        "x-hub-signature-256": sign(raw),
      },
      payload: Buffer.concat([raw, Buffer.from(" ")]),
    });
    expect(tampered.statusCode).toBe(401);
    expect(recordDelivery).toHaveBeenCalledTimes(1);
  } finally {
    await app.close();
    vi.unstubAllEnvs();
  }
});
