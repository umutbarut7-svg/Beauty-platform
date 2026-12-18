import { expect, it, vi } from "vitest";
import {
  syncReviewedProducts,
  productVariantSelection,
  productChange,
  cards,
  type Props,
  type State,
} from "./product-orders.js";
import type { PublicProduct } from "./mvp-inventory.js";
const product: PublicProduct = {
  id: "mask",
  name: "Saç maskesi",
  sku: "M1",
  brand: "Örnek",
  description: null,
  price: "125.50",
  currency: "TRY",
  unit: "UNIT",
  availability: "IN_STOCK",
};
it("uses one scoped search result for both independent orders and appointment additions", async () => {
  const unavailable: PublicProduct = {
    ...product,
    id: "empty",
    availability: "OUT_OF_STOCK",
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      items: [product, unavailable],
      nextCursor: "page2",
    })
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  let state: State = { cart: [] };
  let pending: Promise<void> | undefined;
  const add = vi.fn();
  const props: Props = {
    mode: "shop",
    businessId: "salon-a",
    busy: false,
    api: { request } as never,
    run: (fn) => (pending = fn()),
    catalogView: {
      query: "maske & bakım",
      appointmentCurrency: "TRY",
      addToAppointment: add,
    },
  };
  const view = () =>
    cards(
      props,
      state,
      (value) => {
        state = value;
      },
      () => "synthetic",
    );
  view()[0]!.actions[0]!.click();
  await pending;
  expect(request).toHaveBeenCalledWith(
    "/mvp/v1/catalog/salon-a/products?q=maske+%26+bak%C4%B1m",
  );
  const result = view();
  expect(result.find((x) => x.key === "pempty")?.actions).toEqual([]);
  const found = result.find((x) => x.key === "pmask")!;
  found.actions.find((x) => x.label.startsWith("Randevuya ekle"))?.click();
  expect(add).toHaveBeenCalledWith(product);
  found.actions.find((x) => x.label === "Sepete ekle")?.click();
  expect(state.cart[0]).toMatchObject({
    productId: "mask",
    quantity: 1,
    price: "125.50",
  });
  view()
    .find((x) => x.key === "more")
    ?.actions[0]?.click();
  await pending;
  expect(request).toHaveBeenLastCalledWith(
    "/mvp/v1/catalog/salon-a/products?q=maske+%26+bak%C4%B1m&after=page2",
  );
});

it("hides previous results on query change without losing the independent cart", () => {
  const request = vi.fn();
  const state: State = {
    cart: [
      {
        productId: "mask",
        name: product.name,
        currency: "TRY",
        price: product.price,
        quantity: 1,
      },
    ],
    goods: { items: [product], nextCursor: "old" },
    goodsQuery: "maske",
  };
  const props: Props = {
    mode: "shop",
    businessId: "salon-a",
    api: { request } as never,
    busy: false,
    run: (fn) => fn(),
    catalogView: { query: "ş" },
  };
  const rows = cards(props, state, vi.fn(), () => "unused");
  expect(rows.find((x) => x.key === "pmask")).toBeUndefined();
  expect(rows.find((x) => x.key === "more")).toBeUndefined();
  expect(rows.find((x) => x.key === "linemask")).toBeDefined();
  expect(rows[0]?.actions).toEqual([]);
  expect(request).not.toHaveBeenCalled();
});

it("synchronizes hidden cards without accepting new prices or losing a pending order", () => {
  const state: State = {
    goods: { items: [product], nextCursor: null },
    cart: [
      {
        productId: product.id,
        name: product.name,
        currency: product.currency,
        price: product.price,
        quantity: 2,
      },
    ],
    confirm: "submit",
  };
  const changed = syncReviewedProducts(state, [
    { ...product, price: "135.50" },
  ]);
  expect(changed.goods?.items[0]?.price).toBe("135.50");
  expect(changed.confirm).toBeUndefined();
  expect(changed.cart).toEqual(state.cart);
  const depleted = syncReviewedProducts({ ...changed, pending: "retry" }, [
    { ...product, availability: "OUT_OF_STOCK" },
  ]);
  expect(depleted.pending).toBe("retry");
  expect(depleted.cart).toEqual(state.cart);
  expect(depleted.goods?.items).toEqual([]);
});

it("keeps both quantities distinct and only blocks the cart with a stale price or limit", () => {
  const line = {
    productId: product.id,
    name: product.name,
    currency: "TRY",
    quantity: 2,
    price: "125.5",
  };
  const render = (price: string, quantity: number, cartPrice: string) => {
    const state: State = {
      goods: { items: [product], nextCursor: null },
      goodsQuery: "",
      cart: [{ ...line, price: cartPrice }],
    };
    const props: Props = {
      mode: "shop",
      businessId: "salon",
      api: { request: vi.fn() } as never,
      busy: false,
      run: (fn) => fn(),
      catalogView: {
        query: "",
        appointmentCurrency: "TRY",
        appointmentProducts: [{ ...line, price, quantity }],
        addToAppointment: vi.fn(),
      },
    };
    return cards(props, state, vi.fn(), () => "unused").find(
      (row) => row.product,
    )!;
  };
  const both = render("125.5", 3, "125.5");
  expect(both.basketSummary).toBe("Ürün sepetinde 2 adet · Randevuda 3 adet");
  expect(both.actions).toHaveLength(2);
  expect(render("125.49", 3, "125.50").actions.map((a) => a.label)).toEqual([
    "Bir adet daha ekle",
  ]);
  expect(render("125.50", 3, "125.49").actions.map((a) => a.label)).toEqual([
    "Randevuya ekle · " + product.name,
  ]);
  expect(render("125.50", 99, "125.49").actions).toEqual([]);
});

it("rejects a same-price product variant change instead of silently replacing the selection", () => {
  const first = {
    ...product,
    variantKey: "a".repeat(64),
    variantLabel: "Gold · T-01",
  };
  const line = {
    productId: first.id,
    name: first.name,
    price: first.price,
    currency: first.currency,
    quantity: 1,
    ...productVariantSelection(first),
  };
  expect(productChange(line, [first])).toBeNull();
  expect(
    productChange(line, [
      { ...first, variantKey: "b".repeat(64), variantLabel: "Gold · T-02" },
    ]),
  ).toBe("unavailable");
  expect(() =>
    productVariantSelection({ ...first, variantKey: "invalid" }),
  ).toThrow();
});
