import { bookingBasket, type productOrders } from "@beauty-platform/types";

// This is the agreed basket, never a payment balance or a refund estimate.
export function checkoutSummary(item: productOrders.CheckoutReceipt) {
  const booking = item.kind === "booking";
  const amount = booking
    ? bookingBasket.total(
        [
          { price: item.servicePrice, currency: item.currency },
          ...item.products,
        ],
        item.currency,
      )
    : item.total;
  const historical = [
    "CANCELLED",
    "PARTIALLY_RETURNED",
    "RETURNED",
    "NO_SHOW",
  ].includes(item.status);
  const title = historical
    ? "İlk kayıt tutarı"
    : booking && item.products.length
      ? "Hizmet ve ürün toplamı"
      : booking
        ? "Hizmet tutarı"
        : "Sipariş tutarı";
  return {
    title,
    amount,
    reference: JSON.stringify([item.kind, item.businessId, item.id]),
    units: item.products.reduce((sum, line) => sum + line.quantity, 0),
  };
}
