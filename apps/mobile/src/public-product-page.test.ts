import { MvpApiClient } from "@beauty-platform/types";
import { expect, it } from "vitest";
import { readPublicProductPage } from "./public-product-page";

function client(items: unknown[], nextCursor: string) {
  return new MvpApiClient("https://example.test", async (input) => {
    expect(String(input)).toBe(
      "https://example.test/mvp/v1/catalog/salon-a/products?after=product-a",
    );
    return Response.json({ items, nextCursor });
  });
}

it("updates overlapping catalog rows and keeps one entry per product", async () => {
  const rows = [{ id: "product-a", name: "Updated" }, { id: "product-b" }];
  await expect(
    readPublicProductPage(
      client([...rows, rows[1]], "product-b"),
      "salon-a",
      "product-a",
      [],
    ),
  ).resolves.toEqual({ items: rows, nextCursor: "product-b" });
});

it("rejects a catalog page that cannot advance", async () => {
  await expect(
    readPublicProductPage(client([], "product-a"), "salon-a", "product-a", []),
  ).rejects.toThrow("did not advance");
});
