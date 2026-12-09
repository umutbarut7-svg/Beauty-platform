import { describe, expect, it, vi } from "vitest";
import { demandNoticeClient, parseDemandInbox } from "./demand-notices";
const row = {
  id: "notice",
  category: "DEMAND",
  createdAt: "2026-12-09T12:00:00.000Z",
  readAt: null,
};
describe("customer demand inbox", () => {
  it("keeps only approved presentation fields and preserves total unread count", () => {
    expect(
      parseDemandInbox({
        items: [{ ...row, ownerId: "private", body: "untrusted" }],
        unreadCount: 2,
      }),
    ).toEqual({
      items: [{ id: row.id, createdAt: row.createdAt, readAt: null }],
      unreadCount: 2,
    });
  });
  it.each([
    { items: [row, row], unreadCount: 2 },
    { items: [row], unreadCount: 0 },
    { items: [{ ...row, id: "../foreign" }], unreadCount: 1 },
    { items: [{ ...row, readAt: "2020-01-01" }], unreadCount: 0 },
  ])("rejects invalid, duplicate or inconsistent rows", (input) => {
    expect(() => parseDemandInbox(input)).toThrow();
  });
  it("uses owner-scoped API without injecting a tenant or retrying a write", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ items: [row], unreadCount: 1 })
      .mockResolvedValueOnce({ id: "notice", readAt: row.createdAt })
      .mockResolvedValueOnce({ id: "foreign", readAt: row.createdAt });
    const client = demandNoticeClient({ request } as never);
    await client.list();
    await client.read("notice");
    await expect(client.read("notice")).rejects.toThrow();
    await expect(client.read("../foreign")).rejects.toThrow();
    expect(request.mock.calls).toEqual([
      ["/discovery/result-demands/notices"],
      ["/discovery/result-demands/notices/notice/read", "POST"],
      ["/discovery/result-demands/notices/notice/read", "POST"],
    ]);
  });
});
