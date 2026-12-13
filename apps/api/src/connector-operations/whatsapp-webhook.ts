import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";

export const whatsappMessageId = /^wamid\.[A-Za-z0-9._+/=-]{1,192}$/;
const deliveryRank = { SENT: 1, FAILED: 2, DELIVERED: 3, READ: 4 } as const;
type DeliveryStatus = keyof typeof deliveryRank;
export type WhatsAppInbound = {
  messageId: string;
  from: string;
  body: string;
  at: Date;
};

export type WhatsAppDelivery = {
  messageId: string;
  status: DeliveryStatus;
  at: string;
};

export function advanceDelivery(previous: unknown, next: DeliveryStatus) {
  return (
    typeof previous !== "string" ||
    !Object.hasOwn(deliveryRank, previous) ||
    deliveryRank[next] > deliveryRank[previous as DeliveryStatus]
  );
}

export function whatsappWebhookConfig(env: NodeJS.ProcessEnv = process.env) {
  const {
    ORZELL_WHATSAPP_WEBHOOK_ENABLED: enabled,
    ORZELL_WHATSAPP_PILOT_BUSINESS_ID: businessId,
    ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID: accountId,
    ORZELL_WHATSAPP_PHONE_NUMBER_ID: senderId,
    ORZELL_WHATSAPP_WEBHOOK_APP_SECRET: appSecret,
    ORZELL_WHATSAPP_WEBHOOK_VERIFY_TOKEN: verifyToken,
  } = env;
  if (
    enabled !== "true" ||
    !businessId ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(businessId) ||
    !accountId ||
    !/^[0-9]{1,32}$/.test(accountId) ||
    !senderId ||
    !/^[0-9]{1,32}$/.test(senderId) ||
    !appSecret ||
    !/^[a-fA-F0-9]{32}$/.test(appSecret) ||
    !verifyToken ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(verifyToken)
  )
    throw new NotFoundException();
  return { businessId, accountId, senderId, appSecret, verifyToken };
}

type Config = ReturnType<typeof whatsappWebhookConfig>;
const unauthorized = () =>
  new UnauthorizedException("Invalid WhatsApp webhook authorization");
const invalid = () =>
  new BadRequestException("Invalid WhatsApp webhook payload");

function record(input: unknown): Record<string, unknown> | undefined {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : undefined;
}

export function verifyWhatsappChallenge(
  config: Config,
  mode: unknown,
  token: unknown,
  challenge: unknown,
) {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (
    mode !== "subscribe" ||
    typeof token !== "string" ||
    !/^[A-Za-z0-9_-]{32,128}$/.test(token) ||
    !timingSafeEqual(digest(token), digest(config.verifyToken)) ||
    typeof challenge !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(challenge)
  )
    throw unauthorized();
  return challenge;
}

export function verifyWhatsappWebhooks(
  config: Config,
  raw: unknown,
  signature: unknown,
  inbound?: WhatsAppInbound[],
): WhatsAppDelivery[] {
  if (
    !Buffer.isBuffer(raw) ||
    raw.length === 0 ||
    raw.length > 256 * 1024 ||
    typeof signature !== "string" ||
    !/^sha256=[a-f0-9]{64}$/.test(signature) ||
    !timingSafeEqual(
      createHmac("sha256", config.appSecret).update(raw).digest(),
      Buffer.from(signature.slice(7), "hex"),
    )
  )
    throw unauthorized();

  let input: unknown;
  try {
    input = JSON.parse(raw.toString("utf8")) as unknown;
  } catch {
    throw invalid();
  }
  const body = record(input);
  if (
    body?.object !== "whatsapp_business_account" ||
    !Array.isArray(body.entry)
  )
    throw invalid();
  const statuses = new Map<string, WhatsAppDelivery>();
  let inspected = 0;
  for (const incoming of body.entry as unknown[]) {
    const entry = record(incoming);
    if (entry?.id !== config.accountId || !Array.isArray(entry.changes))
      continue;
    for (const incomingChange of entry.changes as unknown[]) {
      const change = record(incomingChange);
      if (change?.field !== "messages") continue;
      const value = record(change.value);
      if (
        record(value?.metadata)?.phone_number_id !== config.senderId ||
        value?.messaging_product !== "whatsapp"
      )
        continue;
      if (inbound && Array.isArray(value.messages)) {
        for (const incomingMessage of value.messages as unknown[]) {
          if (++inspected > 100) throw invalid();
          const event = record(incomingMessage);
          const body = record(event?.text)?.body;
          if (
            event?.type !== "text" ||
            typeof event.id !== "string" ||
            !whatsappMessageId.test(event.id) ||
            typeof event.from !== "string" ||
            !/^[1-9][0-9]{7,14}$/.test(event.from) ||
            typeof event.timestamp !== "string" ||
            !/^[1-9][0-9]{9}$/.test(event.timestamp) ||
            typeof body !== "string" ||
            !body.trim() ||
            body.includes("\0") ||
            Buffer.byteLength(body, "utf8") > 4096
          )
            continue;
          inbound.push({
            messageId: event.id,
            from: "+" + event.from,
            body,
            at: new Date(Number(event.timestamp) * 1000),
          });
        }
      }
      if (!Array.isArray(value.statuses)) continue;
      for (const incomingStatus of value.statuses as unknown[]) {
        if (++inspected > 100) throw invalid();
        const event = record(incomingStatus);
        if (
          typeof event?.id !== "string" ||
          !whatsappMessageId.test(event.id) ||
          typeof event.status !== "string" ||
          !/^(sent|failed|delivered|read)$/.test(event.status) ||
          typeof event.timestamp !== "string" ||
          !/^[1-9][0-9]{9}$/.test(event.timestamp)
        )
          continue;
        const status = event.status.toUpperCase() as DeliveryStatus;
        if (advanceDelivery(statuses.get(event.id)?.status, status)) {
          statuses.set(event.id, {
            messageId: event.id,
            status,
            at: new Date(Number(event.timestamp) * 1000).toISOString(),
          });
        }
      }
    }
  }
  return [...statuses.values()];
}
