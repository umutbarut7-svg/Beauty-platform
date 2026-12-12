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
