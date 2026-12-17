import { productOrders } from "@beauty-platform/types";
type State = productOrders.State;
type Pending = { pending: string; cart: State["cart"] };

// One instance per sign-in, never persisted to disk. Keep only the submitted
// lines and request key, not catalogue photos, other receipts or UI decisions.
export class PickupRecovery {
  private readonly entries = new Map<string, Pending>();
  private readonly observers = new Map<
    string,
    (receipt: productOrders.CheckoutReceipt) => void
  >();
  confirm(customer: string, receipt: productOrders.CheckoutReceipt) {
    if (receipt.kind !== "pickup") return;
    const key = JSON.stringify([customer, receipt.businessId]);
    const entry = this.entries.get(key);
    if (
      !entry ||
      !productOrders.matchesPending(receipt, entry, receipt.businessId)
    )
      return;
    this.entries.delete(key);
    this.observers.get(key)?.(receipt);
  }
  forShop(customer: string, business: string) {
    const key = JSON.stringify([customer, business]);
    const copy = (cart: State["cart"]) =>
      cart.map(({ productId, name, quantity, price, currency }) => ({
        productId,
        name,
        quantity,
        price,
        currency,
      }));
    return {
      observe: (listener: (receipt: productOrders.CheckoutReceipt) => void) => {
        this.observers.set(key, listener);
        return () => {
          if (this.observers.get(key) === listener) this.observers.delete(key);
        };
      },
      restore: (): State => {
        const entry = this.entries.get(key);
        return entry
          ? { pending: entry.pending, cart: copy(entry.cart) }
          : { cart: [] };
      },
      // A late completion from a closed screen must not clear a newer request.
      writer: (previous: State, render: (state: State) => void) => {
        let expected = previous.pending;
        return (next: State) => {
          if (this.entries.get(key)?.pending !== expected)
            throw new Error("Sipariş durumu değişti. Vitrini yeniden aç.");
          if (next.pending) {
            if (expected && next.pending !== expected)
              throw new Error("Bekleyen sipariş değiştirilemez.");
            if (!expected)
              this.entries.set(key, {
                pending: next.pending,
                cart: copy(next.cart),
              });
          } else if (expected) this.entries.delete(key);
          expected = next.pending;
          render(next);
        };
      },
    };
  }
}
export type PickupScope = ReturnType<PickupRecovery["forShop"]>;
