import { expect, it, vi } from "vitest";
import { readMyStockProofs, stockProofReader } from "./business-inventory.js";
const receipt = {
  id: "move",
  kind: "movement",
  sku: "SKU",
  createdAt: "2026-12-01T10:00:00Z",
  unit: "G",
  quantity: "2.5",
  quantityAfter: "7.5",
  direction: "OUT",
};
const page = {
  actorId: "me",
  businessId: "salon",
  items: [receipt],
  nextCursor: null,
};
it("drops responses that arrive after locking or switching accounts without replaying a write", async () => {
  let finish!: (p: unknown) => void;
  const request = vi
    .fn()
    .mockReturnValueOnce(
      new Promise((done) => {
        finish = done;
      }),
    )
    .mockResolvedValue({ ...page, items: [] });
  const publish = vi.fn();
  const reader = stockProofReader({ request }, "salon", "me", publish);
  const stale = reader.read();
  await reader.read();
  expect(request).toHaveBeenCalledTimes(1);
  reader.clear();
  await reader.read();
  finish(page);
  await stale;
  expect(publish).toHaveBeenLastCalledWith({ items: [], nextCursor: null });
  expect(request.mock.calls).toEqual([
    ["/businesses/salon/products/receipts/mine"],
    ["/businesses/salon/products/receipts/mine"],
  ]);
});
it("rejects mixed account, duplicate, broken or nonadvancing proof pages", async () => {
  for (const change of [
    { actorId: "other" },
    { businessId: "foreign" },
    { items: [receipt, receipt] },
    { items: [{ ...receipt, quantity: "0" }] },
    { nextCursor: "bad" },
  ]) {
    const request = vi.fn().mockResolvedValue({ ...page, ...change });
    await expect(
      readMyStockProofs({ request }, "salon", "me"),
    ).rejects.toThrow();
  }
  const request = vi.fn().mockResolvedValue(page);
  expect(
    (await readMyStockProofs({ request }, "salon", "me")).items[0]?.summary,
  ).toContain("Çıkış · 2,5 g");
  await expect(
    readMyStockProofs({ request }, "salon", "me", "move"),
  ).rejects.toThrow();
});
