import { expect, it, vi } from "vitest";
import {
  appendVisualPermissionPage,
  parseVisualPermissionPage,
  readVisualPermissionPage,
  withdrawVisualPermission,
} from "./visual-permission-center.js";
import type { MvpApiClient } from "./mvp-client.js";

const now = Date.now();
function grant(index = 0) {
  return {
    id: "grant-" + String(99 - index),
    area: "HAIR" as const,
    purpose:
      index === 0 ? ("DESIRED_LOOK" as const) : ("SELF_ANALYSIS" as const),
    reusable: index !== 0,
    createdAt: new Date(now - (index + 1) * 1000).toISOString(),
    expiresAt: new Date(now + 3600000).toISOString(),
  };
}
function fixture() {
  const items = Array.from({ length: 50 }, (_, i) => grant(i));
  return { area: "HAIR", items, nextCursor: items[49]!.id };
}
it("reads exact active scoped grant metadata, strips unknown fields and retains pagination even if a row expired in transit", () => {
  const raw = fixture();
  raw.items[49]!.expiresAt = new Date(now - 1000).toISOString();
  const page = parseVisualPermissionPage(
    { ...raw, items: raw.items.map((row) => ({ ...row, photo: "private" })) },
    "HAIR",
    now,
  );
  expect(page.items).toEqual(raw.items.slice(0, 49));
  expect(page.nextCursor).toBe(raw.nextCursor);
});
it("rejects wrong scope, duplicate or disordered metadata, unknown purpose, reusable target, malformed timestamps and cursor", () => {
  const raw = fixture();
  const bad = [
    { ...raw, area: "NAIL" },
    { ...raw, items: [grant(0), grant(0)], nextCursor: null },
    { ...raw, items: [grant(1), grant(0)], nextCursor: null },
    { ...raw, items: [{ ...grant(), area: "SKIN" }], nextCursor: null },
    { ...raw, items: [{ ...grant(), purpose: "OTHER" }], nextCursor: null },
    { ...raw, items: [{ ...grant(), reusable: true }], nextCursor: null },
    {
      ...raw,
      items: [{ ...grant(), expiresAt: "2026-02-31T12:00:00Z" }],
      nextCursor: null,
    },
    { ...raw, nextCursor: "foreign" },
  ];
  for (const value of bad)
    expect(() => parseVisualPermissionPage(value, "HAIR", now)).toThrow();
});
it("only reads the explicit scoped cursor and rejects replayed anchors", async () => {
  const request = vi.fn().mockResolvedValue({
    area: "HAIR",
    items: [grant()],
    nextCursor: null,
  });
  const api = { request } as Pick<MvpApiClient, "request">;
  await expect(
    readVisualPermissionPage(api, "HAIR", "older"),
  ).resolves.toMatchObject({
    items: [grant()],
  });
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/mvp/v1/photos/consents/page?area=HAIR&after=older",
  );
  await expect(
    readVisualPermissionPage(api, "HAIR", grant().id),
  ).rejects.toThrow();
  await expect(
    readVisualPermissionPage(api, "HAIR", "../bad"),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});
it("withdraws only the named live grant and requires an explicit server receipt; no automatic retry", async () => {
  const request = vi.fn().mockResolvedValue({
    status: "REVOKED",
    physicalErasure: "PENDING_WORKER",
  });
  const api = { request } as Pick<MvpApiClient, "request">;
  await withdrawVisualPermission(api, grant());
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "/mvp/v1/photos/consents/grant-99/withdraw",
    "POST",
  );
  request.mockResolvedValueOnce({ status: "REVOKED" });
  await expect(withdrawVisualPermission(api, grant())).rejects.toThrow();
  request.mockRejectedValueOnce(new Error("lost response"));
  await expect(withdrawVisualPermission(api, grant())).rejects.toThrow(
    "lost response",
  );
  await expect(
    withdrawVisualPermission(api, {
      ...grant(),
      expiresAt: new Date(now - 1).toISOString(),
    }),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(3);
});

it("appends only same-area older unique permission pages and drops grants expired since the previous read", () => {
  const previous = parseVisualPermissionPage(fixture(), "HAIR", now);
  const next = {
    area: "HAIR" as const,
    items: [grant(50), grant(51)],
    nextCursor: null,
  };
  const expired = {
    ...previous,
    items: previous.items.map((row, i) =>
      i === 0 ? { ...row, expiresAt: new Date(now - 1).toISOString() } : row,
    ),
  };
  const combined = appendVisualPermissionPage(expired, next, now);
  expect(combined.items).toHaveLength(51);
  expect(combined.items.at(-1)).toEqual(grant(51));
  expect(combined.items.some((row) => row.id === grant(0).id)).toBe(false);
  expect(combined.nextCursor).toBeNull();
});
it("rejects changed area, replay, overlapping rows and inconsistent ordering across permission pages", () => {
  const previous = parseVisualPermissionPage(fixture(), "HAIR", now);
  const next = { area: "HAIR" as const, items: [grant(50)], nextCursor: null };
  for (const wrong of [
    { ...next, area: "SKIN" as const },
    { ...next, nextCursor: previous.nextCursor },
    { ...next, items: [grant(10)] },
    { ...next, items: [{ ...grant(50), createdAt: grant(1).createdAt }] },
  ])
    expect(() => appendVisualPermissionPage(previous, wrong, now)).toThrow();
  expect(() =>
    appendVisualPermissionPage({ ...previous, nextCursor: null }, next, now),
  ).toThrow();
});
