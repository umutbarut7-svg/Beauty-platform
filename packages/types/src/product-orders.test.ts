import { expect, it, vi } from "vitest";
import { cards, type Props, type State } from "./product-orders.js";
import { ApiError, type MvpApiClient } from "./mvp-client.js";
const item = {
  name: "Bakım",
  unit: "UNIT",
  availability: "IN_STOCK",
  price: "12.50",
  currency: "TRY",
  id: "product",
};
const order = {
  businessId: "shop",
  businessName: "Pilot",
  id: "order",
  currency: "TRY",
  createdAt: "2026-12-16T12:00:00Z",
  products: [
    {
      productId: item.id,
      name: item.name,
      price: item.price,
      quantity: 2,
      returnedQuantity: 0,
    },
  ],
  total: "25.00",
  status: "PENDING",
  requestId: "request_1",
  ticketId: null,
};
function harness(mode: "shop" | "staff" | "history" = "shop", writable = true) {
  let state: State = { cart: [] },
    action: Promise<void> | undefined;
  const request = vi.fn(),
    openTicket = vi.fn(async () => {});
  const common = {
    api: { request } as unknown as MvpApiClient,
    busy: false,
    run: (fn: () => Promise<void>) => (action = fn()),
  };
  const props: Props =
    mode === "staff"
      ? { ...common, mode, businessId: "shop", openTicket, writable }
      : mode === "shop"
        ? { ...common, mode, businessId: "shop" }
        : { ...common, mode };
  const view = () =>
    cards(
      props,
      state,
      (next) => {
        state = next;
      },
      () => "request_1",
    );
  const labels = () => view().flatMap((c) => c.actions.map((a) => a.label));
  async function click(label: string) {
    action = undefined;
    const button = view()
      .flatMap((c) => c.actions)
      .find((a) => a.label === label);
    if (!button) throw new Error("Missing " + label);
    button.click();
    await action;
  }
  return { request, openTicket, view, click, labels, state: () => state };
}
it("orders without an appointment and reconciles a lost response by request id", async () => {
  const h = harness();
  h.request
    .mockResolvedValueOnce({ items: [item], nextCursor: null })
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ items: [order], nextCursor: null });
  for (const label of [
    "Randevusuz ürün siparişi",
    "Sepete ekle",
    "Bir adet daha ekle",
    "Siparişi incele",
    "İşletmeden teslimi onayla",
  ])
    await h.click(label);
  expect(h.request.mock.calls[1]).toEqual([
    "/businesses/shop/product-orders",
    "POST",
    {
      requestId: "request_1",
      currency: "TRY",
      products: [{ productId: item.id, quantity: 2, price: item.price }],
    },
  ]);
  expect(h.labels()).not.toContain("Sepeti temizle");
  await h.click("Siparişleri göster");
  expect(h.request.mock.calls[2]).toEqual(["/product-orders"]);
  expect(h.state().pending).toBeUndefined();
  expect(h.state().cart).toEqual([]);
  expect(h.state().orders?.items[0]?.id).toBe("order");
});
it("confirmation sends a scoped delivery and opens the resulting retail ticket", async () => {
  const h = harness("staff");
  h.request
    .mockResolvedValueOnce({ items: [order], nextCursor: null })
    .mockResolvedValueOnce({
      ...order,
      status: "DELIVERED",
      ticketId: "ticket",
    });
  await h.click("Siparişleri göster");
  await h.click("Teslim et");
  expect(h.request).toHaveBeenCalledTimes(1);
  await h.click("Teslimi onayla ve stoktan düş");
  expect(h.request.mock.calls[1]).toEqual([
    "/businesses/shop/product-orders/order/deliver",
    "POST",
  ]);
  expect(h.labels()).not.toContain("Siparişi iptal et");
  await h.click("Tahsilat ve iade");
  expect(h.openTicket).toHaveBeenCalledWith("ticket");
});
it("rejects another business, suppresses writes on a blocked sales journal", async () => {
  const h = harness("staff", false);
  h.request
    .mockResolvedValueOnce({
      items: [{ ...order, businessId: "other" }],
      nextCursor: null,
    })
    .mockResolvedValueOnce({ items: [order], nextCursor: null });
  await expect(h.click("Siparişleri göster")).rejects.toThrow();
  await h.click("Siparişleri göster");
  expect(h.labels()).not.toContain("Teslim et");
  expect(h.labels()).not.toContain("Siparişi iptal et");
});
it("cancels a pending order from the customer's own history", async () => {
  const h = harness("history");
  h.request
    .mockResolvedValueOnce({ items: [order], nextCursor: null })
    .mockResolvedValueOnce({ ...order, status: "CANCELLED" });
  await h.click("Siparişleri göster");
  expect(h.labels()).not.toContain("Teslim et");
  await h.click("Siparişi iptal et");
  await h.click("İptali onayla");
  expect(h.request.mock.calls[1]).toEqual([
    "/businesses/shop/product-orders/order/cancel",
    "POST",
  ]);
  expect(h.labels()).not.toContain("Siparişi iptal et");
});
it("requires a new decision for a changed product even after paging or refreshing", async () => {
  const h = harness();
  h.request
    .mockResolvedValueOnce({ items: [item], nextCursor: null })
    .mockResolvedValueOnce({
      items: [{ ...item, price: "15.00" }],
      nextCursor: null,
    })
    .mockResolvedValueOnce({ items: [], nextCursor: null });
  for (const label of [
    "Randevusuz ürün siparişi",
    "Sepete ekle",
    "Siparişi incele",
    "Ürünleri yenile",
    "Ürünleri yenile",
  ])
    await h.click(label);
  expect(h.labels()).not.toContain("İşletmeden teslimi onayla");
  expect(h.labels()).not.toContain("Siparişi incele");
  expect(h.state().cart[0]?.price).toBe("12.50");
  await h.click("Yeni fiyatı kabul et");
  expect(h.state().cart[0]?.price).toBe("15.00");
  expect(h.labels()).toContain("Siparişi incele");
  expect(h.request.mock.calls.every((c) => c.length === 1)).toBe(true);
});
it("blocks checkout when refreshed stock is empty and removes all units together", async () => {
  const h = harness();
  h.request
    .mockResolvedValueOnce({ items: [item], nextCursor: null })
    .mockResolvedValueOnce({
      items: [{ ...item, availability: "OUT_OF_STOCK" }],
      nextCursor: null,
    });
  for (const label of [
    "Randevusuz ürün siparişi",
    "Sepete ekle",
    "Bir adet daha ekle",
    "Ürünleri yenile",
  ])
    await h.click(label);
  expect(h.labels()).not.toContain("Siparişi incele");
  await h.click("Ürünü çıkar");
  expect(h.state().cart).toEqual([]);
});

it.each([
  [[], "Ürünü çıkar"],
  [[{ ...item, price: "14.00" }], "Yeni fiyatı kabul et"],
] as const)(
  "rechecks selected products after a definitive 409 without repeating the order %j",
  async (items, label) => {
    const h = harness();
    h.request
      .mockResolvedValueOnce({ items: [item], nextCursor: null })
      .mockRejectedValueOnce(new ApiError(409))
      .mockResolvedValueOnce({ items, nextCursor: null });
    for (const step of [
      "Randevusuz ürün siparişi",
      "Sepete ekle",
      "Siparişi incele",
      "İşletmeden teslimi onayla",
    ])
      await h.click(step);
    expect(h.request.mock.calls[2]).toEqual([
      "/mvp/v1/catalog/shop/products/selection?ids=product",
    ]);
    expect(h.request).toHaveBeenCalledTimes(3);
    expect(h.state().pending).toBeUndefined();
    expect(h.view().find((c) => c.key === "checkout")?.title).toBe(
      "Ürünleri kontrol et",
    );
    expect(h.labels()).toContain(label);
    expect(h.labels()).not.toContain("Siparişi incele");
  },
);

it.each([
  { productId: "different" },
  { quantity: 1, price: "25.00" },
  { quantity: 4, price: "6.25" },
])(
  "keeps the retry key on a mismatched receipt and history row %j",
  async (patch) => {
    const h = harness();
    const wrong = { ...order, products: [{ ...order.products[0]!, ...patch }] };
    h.request
      .mockResolvedValueOnce({ items: [item], nextCursor: null })
      .mockResolvedValueOnce(wrong)
      .mockResolvedValueOnce({ items: [wrong], nextCursor: null })
      .mockResolvedValueOnce({
        ...order,
        products: [{ ...order.products[0]!, price: "12.5" }],
      });
    for (const step of [
      "Randevusuz ürün siparişi",
      "Sepete ekle",
      "Bir adet daha ekle",
      "Siparişi incele",
      "İşletmeden teslimi onayla",
      "Siparişleri göster",
    ])
      await h.click(step);
    expect(h.state().pending).toBe("request_1");
    expect(h.state().cart).toMatchObject([{ productId: item.id, quantity: 2 }]);
    await h.click("Aynı siparişi tekrar sorgula ve gönder");
    expect(h.request.mock.calls[3]).toEqual(h.request.mock.calls[1]);
    expect(h.state().cart).toEqual([]);
    expect(h.state().pending).toBeUndefined();
  },
);

it("loads the storefront with one read and rejects ambiguous catalog pages", async () => {
  const { readCatalog } = await import("./product-orders.js");
  const request = vi
    .fn()
    .mockResolvedValueOnce({ items: [item], nextCursor: null });
  expect((await readCatalog({ request }, "salon")).items).toEqual([item]);
  expect(request.mock.calls).toEqual([["/mvp/v1/catalog/salon/products"]]);
  await expect(readCatalog({ request }, "../other")).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  for (const page of [
    { items: [item, item], nextCursor: null },
    { items: [item], nextCursor: "last" },
    { items: [item], nextCursor: "invalid/cursor" },
    { items: [{ ...item, price: "NaN" }], nextCursor: null },
    { items: [{ ...item, availability: "UNKNOWN" }], nextCursor: null },
  ]) {
    request.mockResolvedValueOnce(page);
    await expect(
      readCatalog({ request }, "salon", "saç bakım", "last"),
    ).rejects.toThrow();
  }
  expect(request.mock.calls[1]).toEqual([
    "/mvp/v1/catalog/salon/products?q=sa%C3%A7+bak%C4%B1m&after=last",
  ]);
});

it.each([
  { ticketId: "unexpected" },
  { status: "DELIVERED" },
  { status: "PARTIALLY_RETURNED", ticketId: "ticket" },
  {
    status: "RETURNED",
    ticketId: "ticket",
    products: [{ ...order.products[0]!, returnedQuantity: 1 }],
  },
  {
    status: "CANCELLED",
    products: [{ ...order.products[0]!, returnedQuantity: 1 }],
  },
])("rejects inconsistent delivery and return evidence %j", async (patch) => {
  const h = harness("staff");
  h.request.mockResolvedValueOnce({
    items: [{ ...order, ...patch }],
    nextCursor: null,
  });
  await expect(h.click("Siparişleri göster")).rejects.toThrow();
  expect(h.labels()).not.toContain("Tahsilat ve iade");
});
it.each([
  { ...order, status: "CANCELLED" },
  {
    ...order,
    status: "DELIVERED",
    ticketId: "ticket",
    products: [{ ...order.products[0]!, productId: "another" }],
  },
  {
    ...order,
    status: "DELIVERED",
    ticketId: "ticket",
    products: [{ ...order.products[0]!, price: "25", quantity: 1 }],
  },
])(
  "preserves the pending order if the delivery action or products differ %j",
  async (wrong) => {
    const h = harness("staff");
    h.request
      .mockResolvedValueOnce({ items: [order], nextCursor: null })
      .mockResolvedValueOnce(wrong);
    await h.click("Siparişleri göster");
    await h.click("Teslim et");
    await expect(h.click("Teslimi onayla ve stoktan düş")).rejects.toThrow();
    expect(h.state().orders?.items[0]?.status).toBe("PENDING");
    expect(h.labels()).not.toContain("Tahsilat ve iade");
  },
);
it("accepts a return that completed before delivery acknowledgement reached the device", async () => {
  const h = harness("staff");
  h.request
    .mockResolvedValueOnce({ items: [order], nextCursor: null })
    .mockResolvedValueOnce({
      ...order,
      status: "PARTIALLY_RETURNED",
      ticketId: "ticket",
      products: [{ ...order.products[0]!, returnedQuantity: 1 }],
    });
  await h.click("Siparişleri göster");
  await h.click("Teslim et");
  await h.click("Teslimi onayla ve stoktan düş");
  expect(h.state().orders?.items[0]?.status).toBe("PARTIALLY_RETURNED");
  await h.click("Tahsilat ve iade");
  expect(h.openTicket).toHaveBeenCalledWith("ticket");
});
it("clears cancellation confirmation on a lost response and reconciles by reading history", async () => {
  const h = harness("history");
  h.request
    .mockResolvedValueOnce({ items: [order], nextCursor: null })
    .mockRejectedValueOnce(new Error("lost"))
    .mockResolvedValueOnce({
      items: [{ ...order, status: "CANCELLED" }],
      nextCursor: null,
    });
  await h.click("Siparişleri göster");
  await h.click("Siparişi iptal et");
  await expect(h.click("İptali onayla")).rejects.toThrow();
  expect(h.state().confirm).toBeUndefined();
  expect(h.state().message).toContain("Siparişleri yenileyerek");
  await h.click("Siparişleri yenile");
  expect(h.state().orders?.items[0]?.status).toBe("CANCELLED");
  expect(
    h.request.mock.calls.filter((call) => call[1] === "POST"),
  ).toHaveLength(1);
});
it("closes standalone history without a write and forgets the pending cancel decision", async () => {
  const h = harness("history");
  h.request.mockResolvedValue({ items: [order], nextCursor: null });
  await h.click("Siparişleri göster");
  expect(h.view().find((c) => c.orderId === "order")?.title).toContain("Pilot");
  await h.click("Siparişi iptal et");
  await h.click("Geçmişi kapat");
  expect(h.state().orders).toBeUndefined();
  expect(h.state().confirm).toBeUndefined();
  await h.click("Siparişleri göster");
  expect(h.labels()).not.toContain("İptali onayla");
  expect(h.request.mock.calls).toEqual([
    ["/product-orders"],
    ["/product-orders"],
  ]);
});
it("hides stale history and cancellation after a failed refresh", async () => {
  const h = harness("history");
  h.request
    .mockResolvedValueOnce({ items: [order], nextCursor: null })
    .mockRejectedValueOnce(Error("offline"));
  await h.click("Siparişleri göster");
  await h.click("Siparişi iptal et");
  await expect(h.click("Siparişleri yenile")).rejects.toThrow();
  expect(h.labels()).toEqual(["Siparişleri göster"]);
  expect(h.state().message).toContain("doğrulanamadı");
});
it("labels partial return totals as historical, without claiming a refund", async () => {
  const h = harness("history");
  h.request.mockResolvedValue({
    items: [
      {
        ...order,
        status: "PARTIALLY_RETURNED",
        ticketId: "t",
        products: [{ ...order.products[0], returnedQuantity: 1 }],
      },
    ],
    nextCursor: null,
  });
  await h.click("Siparişleri göster");
  const lines = h
    .view()
    .find((c) => c.orderId === "order")
    ?.lines.join(" ");
  expect(lines).toContain("İlk sipariş tutarı");
  expect(lines).toContain("İade 1");
  expect(lines).toContain("Para iadesi durumunu");
});
it("validates personal history cursors and refuses duplicate or crossed orders", async () => {
  const page = Array.from({ length: 30 }, (_, n) => ({
    ...order,
    id: "item" + n,
  }));
  for (const invalid of [
    { items: [order, order], nextCursor: null },
    { items: page, nextCursor: "item15" },
    { items: [...page, order], nextCursor: null },
    { items: [{ ...order, businessName: "" }], nextCursor: null },
  ]) {
    const h = harness("history");
    h.request.mockResolvedValueOnce(invalid);
    await expect(h.click("Siparişleri göster")).rejects.toThrow();
    expect(h.state().orders).toBeUndefined();
  }
  const h = harness("history");
  h.request
    .mockResolvedValueOnce({ items: page, nextCursor: "item29" })
    .mockResolvedValueOnce({
      items: [{ ...page[5], businessId: "other" }],
      nextCursor: null,
    });
  await h.click("Siparişleri göster");
  await expect(h.click("Daha eski siparişler")).rejects.toThrow();
  expect(h.request.mock.calls[1]).toEqual(["/product-orders?after=item29"]);
  expect(h.state().orders).toBeUndefined();
});
