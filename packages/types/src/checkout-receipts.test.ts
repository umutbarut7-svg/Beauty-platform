import { expect, it, vi } from "vitest";
import { readCheckoutReceipts, acknowledgeCheckout } from "./product-orders.js";
const line = {
  productId: "product",
  name: "Test",
  quantity: 1,
  price: "1.00",
  currency: "TRY",
};
const booking = {
  kind: "booking" as const,
  id: "booking",
  businessId: "shop",
  businessName: "Shop",
  service: "Service",
  staff: "Stylist",
  status: "CONFIRMED",
  startsAt: "2026-12-01T10:00:00Z",
  endsAt: "2026-12-01T11:00:00Z",
  timezone: "Europe/Istanbul",
  serviceId: "service",
  locationId: "location",
  staffId: "staff",
  servicePrice: "20.00",
  currency: "TRY",
  products: [line],
};
it("reads the signed-in account without replaying either checkout", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ items: [booking], more: false })
    .mockResolvedValueOnce({ acknowledged: true });
  const page = await readCheckoutReceipts({ request });
  expect(page.items).toEqual([booking]);
  expect(request.mock.calls).toEqual([["/customer/checkout-receipts"]]);
  expect(await acknowledgeCheckout({ request }, booking)).toBe(true);
  expect(request.mock.calls[1]).toEqual([
    "/businesses/shop/checkout-receipts/seen",
    "POST",
    { id: "booking", kind: "booking" },
  ]);
});
it.each(
  [
    [booking, booking],
    [{ ...booking, products: [{ ...line, currency: "EUR" }] }],
    [{ ...booking, endsAt: booking.startsAt }],
    [{ ...booking, businessId: "../other" }],
    [{ ...booking, kind: "unknown" }],
    [{ ...booking, timezone: "wrong/zone" }],
  ].map((items) => ({ items })),
)(
  "rejects invalid or ambiguous records without writing %#",
  async ({ items }) => {
    const request = vi.fn().mockResolvedValue({ items, more: false });
    await expect(readCheckoutReceipts({ request })).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  },
);
