import { it, expect, vi } from "vitest";
import { parse, readImportHistory } from "./salon-import.js";
const entry = {
  digest: "a".repeat(64),
  createdAt: "2026-01-01T00:00:00.000Z",
  count: 2,
  reviewed: 4,
};
const page = {
  businessId: "shop",
  sheet: "Müşteriler",
  items: [entry],
  more: false,
};
it("recovers only evidence after sign-in, without sending rows or repeating a write", async () => {
  const request = vi
    .fn()
    .mockResolvedValue({ ...page, items: [{ ...entry, input: "private" }] });
  expect(await readImportHistory({ request }, "shop", "Müşteriler")).toEqual({
    items: [entry],
    more: false,
  });
  expect(request.mock.calls).toEqual([
    [
      "/businesses/shop/setup-import/receipts?sheet=" +
        encodeURIComponent("Müşteriler"),
    ],
  ]);
});
it.each([
  { businessId: "other" },
  { sheet: "Personel" },
  { items: [entry, entry] },
  { items: [{ ...entry, reviewed: 1 }] },
  { items: [{ ...entry, count: 0 }] },
  { items: [{ ...entry, digest: [entry.digest] }] },
  { items: [{ ...entry, createdAt: "2026-02-31T00:00:00.000Z" }] },
  { more: true },
])("rejects a mismatched or incomplete import history %j", async (change) => {
  const request = vi.fn().mockResolvedValue({ ...page, ...change });
  await expect(
    readImportHistory({ request }, "shop", "Müşteriler"),
  ).rejects.toThrow();
});
it("does not conflate legacy import evidence with schedule writes", async () => {
  const request = vi
    .fn()
    .mockResolvedValue({ ...page, items: [{ ...entry, reviewed: null }] });
  await expect(
    readImportHistory({ request }, "shop", "Vardiyalar"),
  ).rejects.toThrow();
  expect(request).not.toHaveBeenCalled();
  expect(
    (await readImportHistory({ request }, "shop", "Müşteriler")).items[0]
      ?.reviewed,
  ).toBeNull();
});
it("identifies the bad phone row without repeating personal fields", () => {
  expect(() =>
    parse(
      "Müşteriler",
      "Test\tOne\t\tone@example.test\nTest\tTwo\tbad-number\ttwo@example.test",
    ),
  ).toThrow(
    /^2\. satır · Telefonu Türkiye numarası veya \+ülke kodu ile girin\.$/,
  );
});
