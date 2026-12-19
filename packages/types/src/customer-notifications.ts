import type { MvpApiClient } from "./mvp-client.js";

export type CustomerNotification = {
  id: string;
  subject: string | null;
  body: string;
  createdAt: string;
  readAt: string | null;
  business: { name: string };
};

export type CustomerNotificationPage = {
  items: CustomerNotification[];
  unreadCount: number;
  nextCursor: string | null;
};

const path = "/mvp/v1/customer/notifications";

export function readCustomerNotifications(api: MvpApiClient, after?: string) {
  return api.request<CustomerNotificationPage>(
    path + (after ? "?after=" + encodeURIComponent(after) : ""),
  );
}

export function markCustomerNotificationRead(api: MvpApiClient, id: string) {
  return api.request<{ id: string }>(
    path + "/" + encodeURIComponent(id) + "/read",
    "POST",
  );
}

export async function readVisibleNotifications(
  api: MvpApiClient,
  page: CustomerNotificationPage,
) {
  const ids = page.items
    .filter((n) => !n.readAt)
    .slice(0, 20)
    .map((n) => n.id);
  if (!ids.length) return page;
  return api.request<CustomerNotificationPage>(path + "/read-visible", "POST", {
    ids,
  });
}

const statusText = {
  RECORDED: "Kayıtlı kredi",
  EXHAUSTED: "Kullanıldı",
  EXPIRED: "Süresi doldu",
  REVOKED: "Geri alındı",
  REVIEW_REQUIRED: "İnceleme gerekiyor",
} as const;
type Reward = {
  id: string;
  businessName: string;
  createdAt: string;
  expiresAt: string | null;
  creditStatus: keyof typeof statusText;
  eligibleRemainderMinor: string;
  currency: string;
  spendingEnabled: false;
};
type RewardPage = { items: Reward[]; nextCursor: string | null };
export function rewardLabel(row: Reward) {
  return statusText[row.creditStatus];
}
export async function readCustomerRewards(
  api: Pick<MvpApiClient, "request">,
  previous?: RewardPage,
): Promise<RewardPage> {
  const id = /^[A-Za-z0-9_-]{1,64}$/;
  const cursor = previous?.nextCursor;
  if (previous && (!cursor || !id.test(cursor)))
    throw new Error("Geçersiz ödül sayfası.");
  const page = await api.request<RewardPage>(
    "/growth/me/reward-history" +
      (cursor ? "?after=" + encodeURIComponent(cursor) : ""),
  );
  const seen = new Set(previous?.items.map((r) => r.id));
  if (
    !Array.isArray(page.items) ||
    page.items.length > 20 ||
    (page.nextCursor !== null &&
      (page.items.length !== 20 || page.items.at(-1)?.id !== page.nextCursor))
  )
    throw new Error("Ödül sayfası doğrulanamadı.");
  for (const row of page.items) {
    if (
      typeof row.id !== "string" ||
      !id.test(row.id) ||
      seen.has(row.id) ||
      typeof row.businessName !== "string" ||
      !row.businessName.trim() ||
      !Object.hasOwn(statusText, row.creditStatus) ||
      row.spendingEnabled !== false ||
      typeof row.eligibleRemainderMinor !== "string" ||
      !/^(0|[1-9]\d{0,18})$/.test(row.eligibleRemainderMinor) ||
      (row.creditStatus === "RECORDED") !==
        (row.eligibleRemainderMinor !== "0") ||
      !/^[A-Z]{3}$/.test(row.currency) ||
      typeof row.createdAt !== "string" ||
      !Number.isFinite(Date.parse(row.createdAt)) ||
      (row.expiresAt !== null &&
        (typeof row.expiresAt !== "string" ||
          !Number.isFinite(Date.parse(row.expiresAt))))
    )
      throw new Error("Ödül kaydı doğrulanamadı.");
    seen.add(row.id);
  }
  return {
    items: [...(previous?.items ?? []), ...page.items],
    nextCursor: page.nextCursor,
  };
}
