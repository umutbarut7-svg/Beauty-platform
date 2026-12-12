import { describe, expect, it, vi } from "vitest";
import { readCatalogMatches } from "./discovery-catalog";

describe("public catalog discovery", () => {
  it("keeps the business query and filters on the business endpoint across pages", async () => {
    const request = vi.fn().mockResolvedValue({
      items: [],
      nextCursor: null,
      meta: { noMatch: true },
    });

    const result = await readCatalogMatches(
      { request },
      "business",
      " Restart & Design ",
      " İstanbul ",
      true,
      "cursor-1",
    );

    const url = new URL(request.mock.calls[0]![0], "https://example.com");
    expect(url.pathname).toBe("/discovery/businesses");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      business: "Restart & Design",
      city: "İstanbul",
      verifiedOnly: "true",
      cursor: "cursor-1",
      limit: "20",
    });
    expect(result).toEqual({ items: [], nextCursor: null, noMatch: true });
  });

  it("keeps specialist IDs scoped to the professional search results", async () => {
    const professionals = [{ id: "staff-1", displayName: "Ayşe" }];
    const request = vi.fn().mockResolvedValue({
      items: [
        {
          businessId: "business-1",
          name: "Studio",
          verified: false,
          city: null,
          services: [],
          professionals,
        },
      ],
      nextCursor: null,
      meta: { noMatch: false },
    });

    const result = await readCatalogMatches(
      { request },
      "professional",
      "Ayşe",
      "",
      false,
    );

    const url = new URL(request.mock.calls[0]![0], "https://example.com");
    expect(url.pathname).toBe("/discovery/professionals");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      professional: "Ayşe",
      verifiedOnly: "false",
      limit: "20",
    });
    expect(result.items[0]?.professionals).toEqual(professionals);
  });
});
