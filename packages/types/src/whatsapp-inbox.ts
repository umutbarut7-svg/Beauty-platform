import { ApiError, type MvpApiClient } from "./mvp-client.js";

type Api = Pick<MvpApiClient, "request">;
const resourceId = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

function path(businessId: string) {
  if (!resourceId.test(businessId))
    throw new Error("İşletme kimliği geçersiz.");
  return "/businesses/" + businessId + "/connectors/whatsapp";
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("WhatsApp yanıtı doğrulanamadı.");
  return value as Record<string, unknown>;
}

async function pilotRequest(
  api: Api,
  url: string,
  method = "GET",
  payload?: unknown,
) {
  try {
    return object(await api.request<unknown>(url, method, payload));
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

export type Consent =
  | { status: "DISABLED" | "ENABLED"; verificationText?: never }
  | { status: "PENDING"; verificationText?: string };

export async function inboxConsent(
  api: Api,
  businessId: string,
  enabled?: boolean,
): Promise<Consent | null> {
  const row = await pilotRequest(
    api,
    "/customer" + path(businessId) + "/inbox-consent",
    enabled === undefined ? "GET" : "PUT",
    enabled === undefined ? undefined : { enabled },
  );
  if (row === null) return null;
  if (row.status === "PENDING") {
    if (enabled === false)
      throw new Error("WhatsApp izninin kaldırıldığı doğrulanamadı.");
    if (enabled !== true && row.verificationText === undefined)
      return { status: "PENDING" };
    if (
      enabled === true &&
      typeof row.verificationText === "string" &&
      /^ORZELL [A-Za-z0-9_-]{8,248}$/.test(row.verificationText)
    )
      return { status: "PENDING", verificationText: row.verificationText };
  } else if (
    row.verificationText === undefined &&
    ((enabled !== true && row.status === "DISABLED") ||
      (enabled !== false && row.status === "ENABLED"))
  ) {
    return { status: row.status };
  }
  throw new Error("WhatsApp izni doğrulanamadı.");
}

export type InboxMessage = {
  id: string;
  customerId: string;
  body: string;
  receivedAt: string;
};

export async function readInbox(
  api: Api,
  businessId: string,
): Promise<InboxMessage[] | null> {
  const row = await pilotRequest(api, path(businessId) + "/inbox");
  if (row === null) return null;
  if (!Array.isArray(row.items) || row.items.length > 50)
    throw new Error("WhatsApp gelen kutusu doğrulanamadı.");
  const items = row.items.map((value): InboxMessage => {
    const item = object(value);
    if (
      typeof item.id !== "string" ||
      !resourceId.test(item.id) ||
      typeof item.customerId !== "string" ||
      !resourceId.test(item.customerId) ||
      typeof item.body !== "string" ||
      !item.body.trim() ||
      item.body.length > 4096 ||
      typeof item.receivedAt !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(
        item.receivedAt,
      ) ||
      !Number.isFinite(Date.parse(item.receivedAt))
    )
      throw new Error("WhatsApp mesajı doğrulanamadı.");
    return {
      id: item.id,
      customerId: item.customerId,
      body: item.body,
      receivedAt: item.receivedAt,
    };
  });
  if (new Set(items.map(({ id }) => id)).size !== items.length)
    throw new Error("WhatsApp gelen kutusu doğrulanamadı.");
  return items;
}

export const consentLabels = {
  DISABLED: "İzin kapalı.",
  PENDING: "WhatsApp doğrulaması bekleniyor.",
  ENABLED: "İzin açık.",
};
