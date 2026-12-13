import type { MvpApiClient } from "./mvp-client.js";

const path = "/discovery/result-demands/notices";
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);
const validTime = (time: unknown): time is string =>
  typeof time === "string" &&
  time.length <= 40 &&
  Number.isFinite(Date.parse(time));
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid demand notice response");
  return value as Record<string, unknown>;
}

export type DemandNotice = {
  id: string;
  createdAt: string;
  readAt: string | null;
};
export type DemandInbox = { items: DemandNotice[]; unreadCount: number };
export function parseDemandInbox(value: unknown): DemandInbox {
  const data = object(value);
  if (
    !Array.isArray(data.items) ||
    data.items.length > 50 ||
    typeof data.unreadCount !== "number" ||
    !Number.isSafeInteger(data.unreadCount) ||
    data.unreadCount < 0
  )
    throw new Error("Invalid demand notice response");
  const seen = new Set<string>();
  const items = data.items.map((item: unknown): DemandNotice => {
    const row = object(item);
    if (
      !validId(row.id) ||
      seen.has(row.id) ||
      row.category !== "DEMAND" ||
      !validTime(row.createdAt) ||
      !(row.readAt === null || validTime(row.readAt)) ||
      (row.readAt !== null &&
        Date.parse(row.readAt) < Date.parse(row.createdAt))
    )
      throw new Error("Invalid demand notice response");
    seen.add(row.id);
    return { id: row.id, createdAt: row.createdAt, readAt: row.readAt };
  });
  if (data.unreadCount < items.filter((row) => row.readAt === null).length)
    throw new Error("Invalid demand notice response");
  return { items, unreadCount: data.unreadCount };
}
export function demandNoticeClient(api: MvpApiClient) {
  return {
    async list() {
      return parseDemandInbox(await api.request<unknown>(path));
    },
    async read(id: string) {
      if (!validId(id)) throw new Error("Invalid demand notice");
      const row = object(
        await api.request<unknown>(path + "/" + id + "/read", "POST"),
      );
      if (row.id !== id || !validTime(row.readAt))
        throw new Error("Invalid demand notice acknowledgement");
      return { id, readAt: row.readAt };
    },
  };
}
