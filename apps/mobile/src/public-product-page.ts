import type {
  MvpApiClient,
  ProductPage,
  PublicProduct,
} from "@beauty-platform/types";

export async function readPublicProductPage(
  api: Pick<MvpApiClient, "request">,
  businessId: string,
  after: string | null,
  previous: PublicProduct[],
): Promise<ProductPage<PublicProduct>> {
  const path = `/mvp/v1/catalog/${encodeURIComponent(businessId)}/products`;
  const page = await api.request<ProductPage<PublicProduct>>(
    after ? `${path}?after=${encodeURIComponent(after)}` : path,
  );
  if (after && page.nextCursor === after)
    throw new Error("Product catalog cursor did not advance");

  const items = new Map(previous.map((product) => [product.id, product]));
  for (const product of page.items) items.set(product.id, product);
  return { items: [...items.values()], nextCursor: page.nextCursor };
}
