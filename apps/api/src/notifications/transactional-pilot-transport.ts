import { hasAsciiControlCharacters } from "@beauty-platform/types";
import type {
  TransactionalChannel,
  TransactionalDeliveryTransport,
} from "./provider.js";

type Binding = { businessId: string; secretReference: string };
type EmailConfig = Binding & { key: string; from: string };
type SmsConfig = Binding & {
  account: string;
  username: string;
  secret: string;
  from: string;
};

type Message = Parameters<TransactionalDeliveryTransport["send"]>[0];
const id = /^[A-Za-z0-9_-]{1,64}$/;
const reference = /^[A-Za-z0-9._:-]{1,128}$/;
const address = /^[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+$/i;
const phone = /^\+[1-9]\d{7,14}$/;
const unavailable = () => new Error("Provider acceptance unavailable");

function binding(
  flag: string | undefined,
  businessId: string | undefined,
  secretReference: string | undefined,
): Binding | undefined {
  if (
    flag !== "true" ||
    !businessId ||
    !id.test(businessId) ||
    !secretReference ||
    !reference.test(secretReference)
  )
    return undefined;
  return { businessId, secretReference };
}

function configuredEmail(env: NodeJS.ProcessEnv): EmailConfig | undefined {
  const scope = binding(
    env.ORZELL_RESEND_PILOT_ENABLED,
    env.ORZELL_RESEND_PILOT_BUSINESS_ID,
    env.ORZELL_RESEND_SECRET_REF,
  );
  const key = env.ORZELL_RESEND_API_KEY;
  const from = env.ORZELL_RESEND_FROM;
  if (
    !scope ||
    !key ||
    !/^re_[A-Za-z0-9_-]{12,256}$/.test(key) ||
    !from ||
    from.length > 254 ||
    !address.test(from)
  )
    return undefined;
  return { ...scope, key, from };
}

function configuredSms(env: NodeJS.ProcessEnv): SmsConfig | undefined {
  const scope = binding(
    env.ORZELL_TWILIO_SMS_PILOT_ENABLED,
    env.ORZELL_TWILIO_SMS_PILOT_BUSINESS_ID,
    env.ORZELL_TWILIO_SMS_SECRET_REF,
  );
  const account = env.ORZELL_TWILIO_ACCOUNT_SID;
  const username = env.ORZELL_TWILIO_API_KEY_SID;
  const secret = env.ORZELL_TWILIO_API_KEY_SECRET;
  const from = env.ORZELL_TWILIO_SMS_FROM;
  if (
    !scope ||
    !account ||
    !/^AC[0-9a-f]{32}$/i.test(account) ||
    !username ||
    !/^SK[0-9a-f]{32}$/i.test(username) ||
    !secret ||
    !/^[A-Za-z0-9._~-]{24,256}$/.test(secret) ||
    !from ||
    !phone.test(from)
  )
    return undefined;
  return { ...scope, account, username, secret, from };
}

async function jsonReceipt(
  response: Response,
): Promise<Record<string, unknown>> {
  const reader = response.body?.getReader();
  if (!reader) throw unavailable();
  if (!response.ok) {
    await reader.cancel();
    throw unavailable();
  }
  const decoder = new TextDecoder();
  let size = 0;
  let body = "";
  for (;;) {
    const { done, value: bytes } = await reader.read();
    if (done) break;
    size += bytes.length;
    if (size > 32_768) {
      await reader.cancel();
      throw unavailable();
    }
    body += decoder.decode(bytes, { stream: true });
  }
  const result: unknown = JSON.parse(body + decoder.decode());
  if (!result || typeof result !== "object" || Array.isArray(result))
    throw unavailable();
  return result as Record<string, unknown>;
}

export function createTransactionalPilotTransport(
  env: NodeJS.ProcessEnv = process.env,
  request: typeof fetch = globalThis.fetch,
): TransactionalDeliveryTransport {
  const email = configuredEmail(env);
  const sms = configuredSms(env);
  const providers = {
    EMAIL: email ? "resend" : "unconfigured",
    SMS: sms ? "twilio-sms" : "unconfigured",
  };
  function allows(
    channel: TransactionalChannel,
    businessId: string,
    secretReference: string,
  ) {
    const config = channel === "EMAIL" ? email : sms;
    return (
      config?.businessId === businessId &&
      config.secretReference === secretReference
    );
  }
  async function sendEmail(message: Message, config: EmailConfig) {
    const subject = message.subject ?? "ORZELL bildirimi";
    if (
      message.recipient.length > 254 ||
      !address.test(message.recipient) ||
      !subject.trim() ||
      subject.length > 300 ||
      hasAsciiControlCharacters(subject)
    )
      throw new Error("Provider message invalid");
    const receipt = await jsonReceipt(
      await request("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${config.key}`,
          "content-type": "application/json",
          "idempotency-key": message.idempotencyKey,
        },
        body: JSON.stringify({
          from: config.from,
          to: [message.recipient],
          subject,
          text: message.body,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      }),
    );
    if (
      typeof receipt.id !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(receipt.id)
    )
      throw unavailable();
    return { providerMessageId: receipt.id };
  }
  async function sendSms(message: Message, config: SmsConfig) {
    if (!phone.test(message.recipient) || [...message.body].length > 1600)
      throw new Error("Provider message invalid");
    const receipt = await jsonReceipt(
      await request(
        `https://api.twilio.com/2010-04-01/Accounts/${config.account}/Messages.json`,
        {
          method: "POST",
          headers: {
            authorization:
              "Basic " +
              Buffer.from(`${config.username}:${config.secret}`).toString(
                "base64",
              ),
            "content-type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({
            From: config.from,
            To: message.recipient,
            Body: message.body,
          }),
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
        },
      ),
    );
    if (
      typeof receipt.sid !== "string" ||
      !/^SM[0-9a-f]{32}$/i.test(receipt.sid) ||
      receipt.account_sid !== config.account ||
      receipt.to !== message.recipient ||
      !["accepted", "queued", "sending", "sent", "delivered"].includes(
        String(receipt.status),
      )
    )
      throw unavailable();
    return { providerMessageId: receipt.sid };
  }
  return {
    providers,
    allows,
    async send(message) {
      if (
        !allows(message.channel, message.businessId, message.secretReference) ||
        !message.body.trim() ||
        message.body.length > 10_000 ||
        !/^orzell-notification:[A-Za-z0-9_-]{1,64}$/.test(
          message.idempotencyKey,
        ) ||
        message.idempotencyKey !==
          "orzell-notification:" + message.notificationId
      )
        throw new Error("Provider message invalid");
      try {
        if (message.channel === "EMAIL" && email)
          return await sendEmail(message, email);
        if (message.channel === "SMS" && sms)
          return await sendSms(message, sms);
      } catch {
        // Provider failures must not leak credentials, recipient data or body.
        // NotificationsService already records one attempt and blocks uncertain replays.
        throw unavailable();
      }
      throw unavailable();
    },
  };
}
