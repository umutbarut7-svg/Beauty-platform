import { expect, it } from "vitest";
import { checkoutSummary } from "./checkout-summary";
const product = {
  productId: "item",
  name: "Mask",
  quantity: 3,
  currency: "TRY",
  price: "0.10",
};
const booking = {
  kind: "booking" as const,
  businessId: "shop",
  id: "id",
  businessName: "Example",
  serviceId: "service",
  service: "Care",
  staffId: null,
  staff: null,
  locationId: null,
  startsAt: "2026-12-01T11:00:00Z",
  endsAt: "2026-12-01T12:00:00Z",
  timezone: "Europe/Istanbul",
  status: "CONFIRMED",
  currency: "TRY",
  servicePrice: "49.99",
  products: [product],
};
it("shows the combined quote without treating product requests as payments", () => {
  expect(checkoutSummary(booking)).toMatchObject({
    amount: "50.29",
    units: 3,
    title: "Hizmet ve ürün toplamı",
  });
  expect(checkoutSummary({ ...booking, products: [] })).toMatchObject({
    amount: "49.99",
    units: 0,
    title: "Hizmet tutarı",
  });
  expect(
    checkoutSummary({ ...booking, businessId: "other" }).reference,
  ).not.toBe(checkoutSummary(booking).reference);
});
it.each(["CANCELLED", "PARTIALLY_RETURNED", "RETURNED"] as const)(
  "keeps the original quote distinct from amounts due for %s",
  (status) => {
    expect(
      checkoutSummary({
        kind: "pickup",
        id: "id",
        businessId: "shop",
        businessName: "Example",
        requestId: "order_request",
        createdAt: "2026-12-01T11:00:00Z",
        currency: "TRY",
        products: [
          {
            ...product,
            returnedQuantity:
              status === "CANCELLED" ? 0 : status === "RETURNED" ? 3 : 1,
          },
        ],
        total: "0.30",
        status,
        ticketId: status === "CANCELLED" ? null : "ticket",
      }),
    ).toMatchObject({ title: "İlk kayıt tutarı", amount: "0.30" });
  },
);
