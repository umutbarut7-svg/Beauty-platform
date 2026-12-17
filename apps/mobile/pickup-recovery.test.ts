import { expect, it, vi } from "vitest";
import { productOrders } from "@beauty-platform/types";
import { PickupRecovery } from "./pickup-recovery";

const line = {
  productId: "item",
  name: "Test",
  quantity: 2,
  price: "4.50",
  currency: "TRY",
};
const receipt = {
  id: "order",
  requestId: "original_key",
  businessId: "shop",
  businessName: "Shop",
  createdAt: "2026-01-01T01:00:00Z",
  currency: "TRY",
  status: "PENDING",
  ticketId: null,
  products: [{ ...line, returnedQuantity: 0 }],
  total: "9.00",
};
it.each(["history", "retry"])(
  "recovers a lost POST after leaving the storefront via %s",
  async (mode) => {
    const memory = new PickupRecovery();
    const shop = memory.forShop("buyer", "shop");
    let state: productOrders.State = { cart: [line] };
    const request = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(
        mode === "history" ? { items: [receipt], nextCursor: null } : receipt,
      );
    const key = vi.fn(() => "original_key");
    let work: Promise<void> | undefined;
    async function press(label: string) {
      const view = productOrders.cards(
        {
          mode: "shop",
          businessId: "shop",
          api: { request } as never,
          busy: false,
          run: (fn) => (work = fn()),
        },
        state,
        shop.writer(state, (value) => {
          state = value;
        }),
        key,
      );
      const action = view
        .flatMap((row) => row.actions)
        .find((a) => a.label === label);
      expect(action).toBeDefined();
      action!.click();
      await work;
    }
    await press("Siparişi incele");
    expect(shop.restore()).toEqual({ cart: [] });
    await press("İşletmeden teslimi onayla");
    state = memory.forShop("buyer", "shop").restore();
    expect(state).toEqual({ pending: "original_key", cart: [line] });
    expect(memory.forShop("buyer", "other").restore().cart).toEqual([]);
    expect(memory.forShop("other", "shop").restore().cart).toEqual([]);
    expect(
      new PickupRecovery().forShop("buyer", "shop").restore().cart,
    ).toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
    await press(
      mode === "history"
        ? "Siparişleri göster"
        : "Aynı siparişi tekrar sorgula ve gönder",
    );
    if (mode === "retry")
      expect(request.mock.calls[1]).toEqual(request.mock.calls[0]);
    else expect(request.mock.calls[1]).toEqual(["/product-orders"]);
    expect(key).toHaveBeenCalledTimes(1);
    expect(shop.restore()).toEqual({ cart: [] });
  },
);
it("does not allow a late receipt to overwrite a newer request", () => {
  const shop = new PickupRecovery().forShop("buyer", "shop");
  const write = shop.writer({ cart: [] }, vi.fn());
  write({ cart: [line], pending: "old" });
  const stale = shop.writer(shop.restore(), vi.fn());
  write({ cart: [] });
  write({ cart: [line], pending: "new" });
  expect(() => stale({ cart: [] })).toThrow();
  expect(shop.restore().pending).toBe("new");
});
