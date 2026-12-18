import {
  productSelection,
  total,
  validProductVariantKey,
  validProductVariantLabel,
  type RequestedProduct,
} from "./booking-basket.js";
import { ApiError, type MvpApiClient } from "./mvp-client.js";
import type { ProductPage, PublicProduct } from "./mvp-inventory.js";

const money = (value: string) => value.replace(".", ",") + "\u00a0₺";
const labels = {
  PENDING: "Teslim bekliyor",
  CANCELLED: "İptal edildi",
  DELIVERED: "Teslim edildi",
  PARTIALLY_RETURNED: "Kısmen iade edildi",
  RETURNED: "İade edildi",
};
type Order = {
  id: string;
  businessId: string;
  businessName: string;
  requestId?: string;
  status: keyof typeof labels;
  currency: string;
  products: (Omit<RequestedProduct, "currency"> & {
    returnedQuantity: number;
  })[];
  total: string;
  createdAt: string;
  ticketId: string | null;
};
export type Props = {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
} & (
  | { mode: "history" }
  | {
      mode: "shop";
      businessId: string;
      onCheckoutSettled?: () => void;
      catalogView?: {
        query: string;
        reviewed?: Review[];
        onProducts?: (items: Review[]) => void;
        appointmentProducts?: readonly RequestedProduct[];
        appointmentCurrency?: string;
        addToAppointment?: (item: PublicProduct) => void;
      };
    }
  | {
      mode: "staff";
      businessId: string;
      writable: boolean;
      openTicket: (id: string) => Promise<void>;
    }
);

// A different search or a partial page must not clear a known price or stock conflict.
export type Review = Pick<
  PublicProduct,
  | "id"
  | "price"
  | "currency"
  | "unit"
  | "availability"
  | "name"
  | "publicThumbnail"
  | "variantKey"
  | "variantLabel"
>;

export function productVariantSelection(
  p: Pick<PublicProduct, "variantKey" | "variantLabel">,
) {
  if (p.variantKey === undefined && p.variantLabel === undefined) return {};
  if (
    !validProductVariantKey(p.variantKey) ||
    !validProductVariantLabel(p.variantLabel)
  )
    throw new Error("Ürün varyantı doğrulanamadı.");
  return { expectedVariant: p.variantKey, variantLabel: p.variantLabel };
}

// Only this complete, bounded lookup can distinguish a delisted item from a
// product outside the current search page. Never retry a write here.
export async function refreshSelection(
  api: MvpApiClient,
  businessId: string,
  cart: readonly RequestedProduct[],
): Promise<Review[]> {
  const ids = cart.map((line) => line.productId);
  if (
    !ids.length ||
    ids.length > 20 ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id))
  )
    throw new Error("Geçersiz ürün seçimi.");
  const page = await api.request<ProductPage<PublicProduct>>(
    "/mvp/v1/catalog/" +
      encodeURIComponent(businessId) +
      "/products/selection?ids=" +
      ids.join(","),
  );
  if (
    page.nextCursor !== null ||
    !Array.isArray(page.items) ||
    page.items.length > ids.length
  )
    throw new Error("Ürünler doğrulanamadı.");
  const found = new Map<string, PublicProduct>();
  for (const row of page.items) {
    if (
      !ids.includes(row.id) ||
      found.has(row.id) ||
      typeof row.name !== "string" ||
      !row.name.trim()
    )
      throw new Error("Ürünler doğrulanamadı.");
    productVariantSelection(row);
    found.set(row.id, row);
  }
  return cart.map(
    (line) =>
      found.get(line.productId) ?? {
        id: line.productId,
        price: line.price,
        name: line.name,
        currency: line.currency,
        availability: "OUT_OF_STOCK" as const,
        unit: "UNIT" as const,
      },
  );
}
export function reviewProducts(
  cart: readonly RequestedProduct[],
  prior: readonly Review[],
  page: readonly Review[],
) {
  const ids = new Set(cart.map((p) => p.productId));
  const items = new Map<string, Review>();
  for (const p of [...prior, ...page]) if (ids.has(p.id)) items.set(p.id, p);
  return [...items.values()];
}
export function productChange(line: RequestedProduct, rows: readonly Review[]) {
  const current = rows.find((p) => p.id === line.productId);
  if (!current) return null;
  if (
    (line.expectedVariant !== undefined &&
      current.variantKey !== line.expectedVariant) ||
    current.unit !== "UNIT" ||
    current.currency !== line.currency ||
    current.availability !== "IN_STOCK" ||
    typeof current.price !== "string" ||
    !/^\d{1,10}(?:\.\d{1,2})?$/.test(current.price) ||
    Number(current.price) <= 0
  )
    return "unavailable";
  return total(
    [{ price: current.price, currency: current.currency }],
    current.currency,
  ) !== total([{ price: line.price, currency: line.currency }], line.currency)
    ? current
    : null;
}
export type State = {
  review?: Review[];
  goods?: ProductPage<PublicProduct>;
  goodsQuery?: string;
  orders?: ProductPage<Order>;
  cart: RequestedProduct[];
  pending?: string;
  confirm?: string;
  message?: string;
};
// A booking conflict may arrive while the product tab is hidden. Update
// cached cards and require a new decision for a separate, overlapping cart.
export function syncReviewedProducts(state: State, updates: Review[]): State {
  const byId = new Map(updates.map((p) => [p.id, p]));
  const goods = state.goods && {
    ...state.goods,
    items: state.goods.items.flatMap((p) => {
      const next = byId.get(p.id);
      if (!next) return [p];
      if (next.availability !== "IN_STOCK") return [];
      return [{ ...p, ...next }];
    }),
  };
  const review = reviewProducts(state.cart, state.review ?? [], updates);
  const conflict = state.cart.some((line) => productChange(line, review));
  return {
    ...state,
    goods,
    review,
    ...(conflict && !state.pending ? { confirm: undefined } : {}),
  };
}
type Action = { label: string; click: () => void };
type Card = {
  orderId?: string;
  product?: PublicProduct;
  basketSummary?: string;
  key: string;
  title: string;
  lines: string[];
  actions: Action[];
};

const idPattern = /^[A-Za-z0-9_-]{1,64}$/;
function endpoint(id: string) {
  if (!idPattern.test(id)) throw new Error("Invalid business");
  return "/businesses/" + id + "/product-orders";
}
function checked(row: Order, businessId?: string) {
  if (
    typeof row.id !== "string" ||
    typeof row.businessId !== "string" ||
    !idPattern.test(row.id) ||
    !idPattern.test(row.businessId) ||
    (businessId && row.businessId !== businessId) ||
    !Object.hasOwn(labels, row.status) ||
    row.currency !== "TRY" ||
    !row.products.length ||
    !Number.isFinite(Date.parse(row.createdAt)) ||
    (row.ticketId != null && !idPattern.test(row.ticketId)) ||
    row.products.some(
      (l) =>
        !Number.isInteger(l.returnedQuantity) ||
        l.returnedQuantity < 0 ||
        l.returnedQuantity > l.quantity,
    )
  )
    throw new Error("Invalid order");
  const hasTicket =
    typeof row.ticketId === "string" && idPattern.test(row.ticketId);
  const returned = row.products.some((line) => line.returnedQuantity > 0);
  const fullyReturned = row.products.every(
    (line) => line.returnedQuantity === line.quantity,
  );
  const fulfilled = ["DELIVERED", "PARTIALLY_RETURNED", "RETURNED"].includes(
    row.status,
  );
  if (
    (fulfilled ? !hasTicket : row.ticketId !== null) ||
    (returned
      ? row.status !== (fullyReturned ? "RETURNED" : "PARTIALLY_RETURNED")
      : row.status === "RETURNED" || row.status === "PARTIALLY_RETURNED")
  )
    throw new Error("Inconsistent order receipt");
  const lines = productSelection(
    row.products.map((l) => ({ ...l, currency: row.currency })),
  ).requestedProducts!;
  if (
    total(lines, "TRY") !==
    total([{ price: row.total, currency: "TRY" }], "TRY")
  )
    throw new Error("Invalid total");
  return row;
}
// A request key identifies a retry, but only the original contents prove
// that its receipt belongs to the cart we are about to clear.
function matchesCart(order: Order, cart: RequestedProduct[]) {
  return (
    order.products.length === cart.length &&
    cart.every((line) =>
      order.products.some(
        (product) =>
          product.productId === line.productId &&
          product.quantity === line.quantity &&
          (line.expectedVariant === undefined ||
            (product.expectedVariant === line.expectedVariant &&
              product.variantLabel === line.variantLabel)) &&
          order.currency === line.currency &&
          total(
            [{ price: product.price, currency: order.currency }],
            order.currency,
          ) ===
            total(
              [{ price: line.price, currency: line.currency }],
              line.currency,
            ),
      ),
    )
  );
}
function append<T extends { id: string }>(
  prior: ProductPage<T> | undefined,
  page: ProductPage<T>,
) {
  if (page.nextCursor && page.nextCursor === prior?.nextCursor)
    throw new Error("Invalid cursor");
  const rows = new Map(prior?.items.map((item) => [item.id, item]));
  page.items.forEach((item) => rows.set(item.id, item));
  return { items: [...rows.values()], nextCursor: page.nextCursor };
}
const query = (cursor?: string | null) =>
  cursor ? "?after=" + encodeURIComponent(cursor) : "";

// One read path for the first tab opening, manual refresh and pagination.
export async function readCatalog(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  term = "",
  after?: string | null,
) {
  if (
    !idPattern.test(businessId) ||
    (after != null && !idPattern.test(after)) ||
    (term && (term.trim() !== term || term.length < 2 || term.length > 80))
  )
    throw new Error("Ürün arama bilgileri geçersiz.");
  const params = new URLSearchParams();
  if (term) params.set("q", term);
  if (after) params.set("after", after);
  const encoded = params.toString();
  const page = await api.request<ProductPage<PublicProduct>>(
    "/mvp/v1/catalog/" +
      businessId +
      "/products" +
      (encoded ? "?" + encoded : ""),
  );
  if (
    !Array.isArray(page?.items) ||
    page.items.length > 50 ||
    page.items.some(
      (row) =>
        !row ||
        typeof row.id !== "string" ||
        !idPattern.test(row.id) ||
        typeof row.name !== "string" ||
        !row.name.trim() ||
        typeof row.price !== "string" ||
        !/^\d{1,10}(?:\.\d{1,2})?$/.test(row.price) ||
        typeof row.currency !== "string" ||
        !/^[A-Z]{3}$/.test(row.currency) ||
        !["G", "ML", "UNIT"].includes(row.unit) ||
        !["IN_STOCK", "OUT_OF_STOCK"].includes(row.availability),
    ) ||
    new Set(page.items.map((p) => p.id)).size !== page.items.length ||
    (page.nextCursor !== null &&
      (!page.items.length ||
        typeof page.nextCursor !== "string" ||
        !idPattern.test(page.nextCursor) ||
        page.nextCursor === after))
  )
    throw new Error("Ürün listesi doğrulanamadı.");
  page.items.forEach(productVariantSelection);
  return page;
}

// The two renderers share confirmation, recovery and paging rules.
export function cards(
  props: Props,
  state: State,
  set: (value: State) => void,
  newId: () => string,
) {
  const { api, run } = props;
  const { cart, orders, goods, pending } = state;
  const result: Card[] = [];
  const change = (patch: Partial<State>) =>
    set({ ...state, confirm: undefined, message: undefined, ...patch });
  const local = (label: string, click: () => void) => ({ label, click });
  const act = (label: string, fn: () => Promise<void>) =>
    local(label, () => void run(fn));
  const confirm = (
    key: string,
    label: string,
    go: string,
    fn: () => Promise<void>,
  ) =>
    state.confirm === key
      ? [act(go, fn), local("Vazgeç", () => change({}))]
      : [local(label, () => change({ confirm: key }))];
  const staff = props.mode === "staff";
  const loadOrders = async (more = false) => {
    const path = staff ? endpoint(props.businessId) : "/product-orders";
    const page = await api.request<ProductPage<Order>>(
      path + query(more ? orders?.nextCursor : null),
    );
    // The API reads 31 rows and emits at most 30, with the last visible
    // order as its continuation. Never silently merge a crossed receipt.
    if (
      !Array.isArray(page?.items) ||
      page.items.length > 30 ||
      (page.nextCursor !== null &&
        (page.items.length !== 30 ||
          typeof page.nextCursor !== "string" ||
          page.nextCursor !== page.items.at(-1)?.id))
    )
      throw new Error("Invalid order page");
    const seen = new Set(more ? orders?.items.map((o) => o.id) : []);
    for (const o of page.items) {
      checked(o, staff ? props.businessId : undefined);
      if (
        seen.has(o.id) ||
        typeof o.businessName !== "string" ||
        !o.businessName.trim()
      )
        throw new Error("Ambiguous order history");
      seen.add(o.id);
    }
    const next = append(more ? orders : undefined, page);
    const found =
      pending &&
      props.mode === "shop" &&
      next.items.find(
        (o) =>
          o.businessId === props.businessId &&
          o.requestId === pending &&
          matchesCart(o, cart),
      );
    change({
      orders: next,
      ...(found
        ? {
            cart: [],
            pending: undefined,
            message: "Sipariş kaydı bulundu · " + found.id,
          }
        : {}),
    });
  };
  const show = (order: Order, message: string) => {
    const remaining = orders?.items.filter((o) => o.id !== order.id) ?? [];
    change({
      orders: {
        items: [order, ...remaining],
        nextCursor: orders?.nextCursor ?? null,
      },
      message,
    });
  };
  if (props.mode === "shop") {
    const { businessId, catalogView } = props;
    const path = endpoint(businessId);
    const term = catalogView?.query.trim() ?? "";
    const validQuery = !term || (term.length >= 2 && term.length <= 80);
    const currentGoods =
      !catalogView || state.goodsQuery === term ? goods : undefined;
    const orderable = (p: PublicProduct) =>
      p.unit === "UNIT" &&
      p.currency === "TRY" &&
      Number(p.price) > 0 &&
      p.availability === "IN_STOCK";
    const catalog = async (more = false) => {
      if (!validQuery || (more && !currentGoods?.nextCursor)) return;
      const page = await readCatalog(
        api,
        businessId,
        term,
        more ? currentGoods?.nextCursor : null,
      );
      const next = append(more ? currentGoods : undefined, page);
      catalogView?.onProducts?.(page.items);
      change({
        review: reviewProducts(cart, state.review ?? [], page.items),
        goods: next,
        goodsQuery: term,
      });
    };
    const products =
      currentGoods?.items.filter((p) => !!catalogView || orderable(p)) ?? [];
    result.push({
      key: "catalog",
      title: catalogView ? "" : "İşletmeden teslim",
      lines: !validQuery
        ? ["En az iki karakter yaz."]
        : currentGoods && !products.length
          ? [
              catalogView
                ? "Yayımlanmış ürün bulunamadı."
                : "Siparişe açık ürün bulunamadı.",
            ]
          : [],
      actions: validQuery
        ? [
            act(
              catalogView
                ? term
                  ? "Ürün ara"
                  : currentGoods
                    ? "Ürünleri yenile"
                    : "İşletmenin ürünlerini gör"
                : goods
                  ? "Ürünleri yenile"
                  : "Randevusuz ürün siparişi",
              () => catalog(),
            ),
          ]
        : [],
    });
    const adjust = (item: RequestedProduct, quantity: number) => {
      const next = cart.filter((l) => l.productId !== item.productId);
      if (quantity) next.push({ ...item, quantity });
      change({
        cart: productSelection(next).requestedProducts ?? [],
        review: reviewProducts(next, state.review ?? [], []),
      });
    };
    for (const p of products) {
      const current = cart.find((l) => l.productId === p.id);
      const item = current ?? {
        productId: p.id,
        name: p.name,
        ...productVariantSelection(p),
        price: p.price,
        currency: p.currency,
        quantity: 0,
      };
      const canOrder =
        orderable(p) &&
        !pending &&
        !productChange(item, [p]) &&
        !productChange(item, state.review ?? []) &&
        item.quantity < 99 &&
        (!!current || cart.length < 20);
      const addToAppointment = catalogView?.addToAppointment;
      const booked = catalogView?.appointmentProducts?.find(
        (line) => line.productId === p.id,
      );
      const mayAddToBooking = booked
        ? booked.quantity < 99 &&
          !productChange(booked, [p]) &&
          !productChange(booked, catalogView?.reviewed ?? [])
        : (catalogView?.appointmentProducts?.length ?? 0) < 20;
      const basketSummary = [
        current ? "Ürün sepetinde " + current.quantity + " adet" : "",
        booked ? "Randevuda " + booked.quantity + " adet" : "",
      ]
        .filter(Boolean)
        .join(" · ");
      result.push({
        key: "p" + p.id,
        product: p,
        ...(basketSummary ? { basketSummary } : {}),
        title: p.name,
        lines: [
          p.variantLabel ?? [p.brand, p.colorCode].filter(Boolean).join(" · "),
          p.description ?? "",
          catalogView
            ? p.price.replace(".", ",") + " " + p.currency
            : money(p.price),
          ...(catalogView
            ? [p.availability === "IN_STOCK" ? "Stokta mevcut" : "Stokta yok"]
            : []),
        ].filter(Boolean),
        actions: [
          ...(canOrder
            ? [
                local(current ? "Bir adet daha ekle" : "Sepete ekle", () =>
                  adjust(item, item.quantity + 1),
                ),
              ]
            : []),
          ...(addToAppointment &&
          mayAddToBooking &&
          p.unit === "UNIT" &&
          p.currency === catalogView?.appointmentCurrency &&
          Number(p.price) > 0 &&
          p.availability === "IN_STOCK"
            ? [local("Randevuya ekle · " + p.name, () => addToAppointment(p))]
            : []),
        ],
      });
    }
    if (currentGoods?.nextCursor)
      result.push({
        key: "more",
        title: "",
        lines: [],
        actions: [act("Diğer ürünler", () => catalog(true))],
      });
    if (cart.length) {
      const conflict = cart.some((line) =>
        productChange(line, state.review ?? []),
      );
      for (const item of cart) {
        const changed = pending
          ? null
          : productChange(item, state.review ?? []);
        result.push({
          key: "line" + item.productId,
          title: item.name,
          lines: [
            ...(item.variantLabel ? [item.variantLabel] : []),
            item.quantity + " × " + money(item.price),
            ...(changed
              ? [
                  changed === "unavailable"
                    ? "Ürün artık alınamıyor. Sepetten çıkar."
                    : "Yeni birim fiyatı · " + money(changed.price),
                ]
              : []),
          ],
          actions: pending
            ? []
            : [
                ...(changed && changed !== "unavailable"
                  ? [
                      local("Yeni fiyatı kabul et", () =>
                        adjust(
                          { ...item, price: changed.price, name: changed.name },
                          item.quantity,
                        ),
                      ),
                    ]
                  : []),
                local(
                  changed === "unavailable"
                    ? "Ürünü çıkar"
                    : item.quantity === 1
                      ? "Kaldır"
                      : "Bir azalt",
                  () =>
                    adjust(
                      item,
                      changed === "unavailable" ? 0 : item.quantity - 1,
                    ),
                ),
              ],
        });
      }
      async function place() {
        if (!pending && conflict) return;
        const requestId = pending ?? newId();
        change({ pending: requestId });
        try {
          const order = checked(
            await api.request<Order>(path, "POST", {
              requestId,
              ...(props.mode === "shop" && props.onCheckoutSettled
                ? { rememberReceipt: true }
                : {}),
              currency: "TRY",
              products: cart.map(
                ({ productId, quantity, price, expectedVariant }) => ({
                  productId,
                  quantity,
                  price,
                  ...(expectedVariant !== undefined ? { expectedVariant } : {}),
                }),
              ),
            }),
            businessId,
          );
          if (order.requestId !== requestId || !matchesCart(order, cart))
            throw new Error("Unexpected order");
          set({
            cart: [],
            orders: { items: [order], nextCursor: null },
            message: "Sipariş kaydedildi · " + order.id,
          });
        } catch (error) {
          if (
            !pending &&
            error instanceof ApiError &&
            [400, 403, 404, 409, 422].includes(error.status)
          ) {
            if (error.status === 409) {
              const review = await refreshSelection(
                api,
                businessId,
                cart,
              ).catch(() => null);
              if (review) catalogView?.onProducts?.(review);
              if (review && cart.some((line) => productChange(line, review))) {
                change({
                  pending: undefined,
                  review,
                  goods: undefined,
                  message: "Ürünler değişti. Sepetini kontrol et.",
                });
                return;
              }
            }
            change({
              pending: undefined,
              message:
                "Sipariş onaylanmadı. Ürünleri yenileyip fiyat ve stokları kontrol et.",
            });
            return;
          }
          change({ pending: requestId });
          if (error instanceof ApiError && error.status === 401) throw error;
        } finally {
          if (props.mode === "shop") props.onCheckoutSettled?.();
        }
      }
      result.push({
        key: "checkout",
        title:
          conflict && !pending
            ? "Ürünleri kontrol et"
            : "Ürün toplamı · " + money(total(cart, "TRY")),
        lines: [
          "Ödeme ve teslim işletmede. Sipariş stok ayırmaz, randevu oluşturmaz.",
          ...(pending
            ? [
                "Sonuç doğrulanamadı. Siparişlerini yenile veya aynı isteği tekrar gönder.",
              ]
            : []),
        ],
        actions: pending
          ? [act("Aynı siparişi tekrar sorgula ve gönder", place)]
          : conflict
            ? []
            : [
                ...confirm(
                  "place",
                  "Siparişi incele",
                  "İşletmeden teslimi onayla",
                  place,
                ),
                local("Sepeti temizle", () => change({ cart: [], review: [] })),
              ],
      });
    }
  }
  const readHistory = async (more = false) => {
    try {
      await loadOrders(more);
    } catch (error) {
      if (props.mode === "history")
        change({
          orders: undefined,
          message:
            "Siparişler doğrulanamadı. Devam etmek için geçmişi yeniden yükle.",
        });
      throw error;
    }
  };
  result.push({
    key: "history",
    title: staff ? "Ürün siparişleri" : "Ürün siparişlerim",
    lines: orders && !orders.items.length ? ["Henüz sipariş yok."] : [],
    actions: [
      act(orders ? "Siparişleri yenile" : "Siparişleri göster", () =>
        readHistory(),
      ),
      ...(props.mode === "history" && orders
        ? [local("Geçmişi kapat", () => change({ orders: undefined }))]
        : []),
    ],
  });
  for (const o of orders?.items ?? []) {
    const actions: Action[] = [];
    if (o.status === "PENDING" && (!staff || props.writable)) {
      const transition = async (action: "cancel" | "deliver") => {
        try {
          const updated = checked(
            await api.request<Order>(
              endpoint(o.businessId) + "/" + o.id + "/" + action,
              "POST",
            ),
            o.businessId,
          );
          // A response with the same total can still be a different basket.
          // Never open a ticket or replace the pending row on a mismatched receipt.
          if (
            updated.id !== o.id ||
            (action === "cancel"
              ? updated.status !== "CANCELLED"
              : !["DELIVERED", "PARTIALLY_RETURNED", "RETURNED"].includes(
                  updated.status,
                )) ||
            !matchesCart(
              updated,
              o.products.map((line) => ({ ...line, currency: o.currency })),
            )
          )
            throw new Error("Order transition not confirmed");
          show(updated, labels[updated.status]);
        } catch (error) {
          change({
            message:
              "İşlem sonucu doğrulanamadı. Siparişleri yenileyerek güncel durumu kontrol et.",
          });
          throw error;
        }
      };
      if (staff)
        actions.push(
          ...confirm(
            "deliver" + o.id,
            "Teslim et",
            "Teslimi onayla ve stoktan düş",
            () => transition("deliver"),
          ),
        );
      actions.push(
        ...confirm("cancel" + o.id, "Siparişi iptal et", "İptali onayla", () =>
          transition("cancel"),
        ),
      );
    }
    const ticket = o.ticketId;
    if (staff && ticket)
      actions.push(act("Tahsilat ve iade", () => props.openTicket(ticket)));
    result.push({
      key: "o" + o.id,
      orderId: o.id,
      title: o.businessName + " · " + labels[o.status],
      lines: [
        "Sipariş " + o.id,
        new Date(o.createdAt).toLocaleString("tr-TR"),
        ...o.products.map(
          (l) =>
            l.name +
            (l.variantLabel ? " · " + l.variantLabel : "") +
            " · " +
            l.quantity +
            " × " +
            money(l.price) +
            (l.returnedQuantity ? " · İade " + l.returnedQuantity : ""),
        ),
        (o.status === "CANCELLED" ||
        o.status === "RETURNED" ||
        o.status === "PARTIALLY_RETURNED"
          ? "İlk sipariş tutarı · "
          : "Sipariş tutarı · ") + money(o.total),
        ...(o.status === "RETURNED" || o.status === "PARTIALLY_RETURNED"
          ? [
              "İade adetleri ürün satırlarında gösterilir. Para iadesi durumunu işletmeden doğrula.",
            ]
          : []),
        ...(staff && o.status === "PENDING"
          ? [
              "Teslimden önce müşteriyle sipariş numarasını doğrula. Tahsilatı ayrıca kaydet.",
            ]
          : []),
      ],
      actions,
    });
  }
  if (orders?.nextCursor)
    result.push({
      key: "older",
      title: "",
      lines: [],
      actions: [act("Daha eski siparişler", () => readHistory(true))],
    });
  return result;
}

type BookingReceipt = {
  kind: "booking";
  id: string;
  businessId: string;
  businessName: string;
  service: string;
  staff: string | null;
  status: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  serviceId: string;
  locationId: string | null;
  staffId: string | null;
  servicePrice: string;
  currency: string;
  products: RequestedProduct[];
};
export type CheckoutReceipt =
  (Order & { kind: "pickup"; requestId: string }) | BookingReceipt;
const validId = (s: unknown) => typeof s === "string" && idPattern.test(s);
const titled = (s: unknown) =>
  typeof s === "string" && !!s.trim() && s.length <= 1200;
export function matchesPending(
  receipt: CheckoutReceipt,
  state: State,
  businessId: string,
) {
  return (
    receipt.kind === "pickup" &&
    receipt.businessId === businessId &&
    receipt.requestId === state.pending &&
    matchesCart(receipt, state.cart)
  );
}
export async function readCheckoutReceipts(api: Pick<MvpApiClient, "request">) {
  const page = await api.request<{ items: CheckoutReceipt[]; more: boolean }>(
    "/customer/checkout-receipts",
  );
  if (
    !Array.isArray(page?.items) ||
    page.items.length > 5 ||
    typeof page.more !== "boolean" ||
    (page.more && page.items.length !== 5)
  )
    throw new Error("Invalid checkout page");
  const seen = new Set<string>();
  for (const item of page.items) {
    if (
      !item ||
      !validId(item.id) ||
      !validId(item.businessId) ||
      !titled(item.businessName)
    )
      throw new Error("Invalid checkout scope");
    const key = item.businessId + ":" + item.kind;
    if (seen.has(key)) throw new Error("Ambiguous checkout");
    seen.add(key);
    if (item.kind === "pickup") {
      checked(item);
      if (!validId(item.requestId)) throw new Error("Missing pickup request");
      continue;
    }
    if (
      item.kind !== "booking" ||
      ![
        "PENDING",
        "CONFIRMED",
        "CHECKED_IN",
        "IN_PROGRESS",
        "COMPLETED",
        "CANCELLED",
        "NO_SHOW",
      ].includes(item.status) ||
      !validId(item.serviceId) ||
      (item.staffId !== null && !validId(item.staffId)) ||
      (item.locationId !== null && !validId(item.locationId)) ||
      !titled(item.service) ||
      (item.staff !== null && !titled(item.staff)) ||
      !titled(item.timezone) ||
      typeof item.startsAt !== "string" ||
      typeof item.endsAt !== "string" ||
      !(Date.parse(item.endsAt) > Date.parse(item.startsAt)) ||
      !Array.isArray(item.products) ||
      typeof item.servicePrice !== "string" ||
      !/^[A-Z]{3}$/.test(item.currency)
    )
      throw new Error("Invalid booking receipt");
    new Intl.DateTimeFormat("tr-TR", { timeZone: item.timezone }).format(
      new Date(item.startsAt),
    );
    const lines = productSelection(item.products).requestedProducts ?? [];
    total(
      [{ price: item.servicePrice, currency: item.currency }, ...lines],
      item.currency,
    );
  }
  return page;
}
export async function acknowledgeCheckout(
  api: Pick<MvpApiClient, "request">,
  item: CheckoutReceipt,
) {
  if (
    !validId(item.businessId) ||
    !validId(item.id) ||
    !["pickup", "booking"].includes(item.kind)
  )
    throw new Error("Invalid checkout scope");
  const response = await api.request<{ acknowledged: boolean }>(
    "/businesses/" + item.businessId + "/checkout-receipts/seen",
    "POST",
    { id: item.id, kind: item.kind },
  );
  if (typeof response?.acknowledged !== "boolean")
    throw new Error("Invalid acknowledgement");
  return response.acknowledged;
}
