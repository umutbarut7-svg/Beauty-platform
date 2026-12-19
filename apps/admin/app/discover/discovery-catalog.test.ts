import { describe, expect, it, vi } from "vitest";
import { categoryOptions, readCatalogMatches } from "./discovery-catalog";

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

it("keeps the selected public sector filter on the service endpoint across pages", async () => {
  const request = vi.fn().mockResolvedValue({
    items: [],
    nextCursor: null,
    meta: { noMatch: true },
  });
  await readCatalogMatches(
    { request },
    "service",
    "",
    "İstanbul",
    true,
    "page-2",
    {
      id: "fitness",
      label: "Fitness",
      field: "subcategoryId",
    },
  );
  const url = new URL(request.mock.calls[0]![0], "https://example.com");
  expect(url.pathname).toBe("/discovery/services");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    subcategoryId: "fitness",
    city: "İstanbul",
    verifiedOnly: "true",
    cursor: "page-2",
    limit: "20",
  });
});

it("matches Turkish category and service names locally without mixing their identifiers", () => {
  const sector = {
    id: "beauty",
    name: "Güzellik",
    subcategories: [{ id: "1", name: "Kadın Kuaförü" }],
    serviceTypes: [
      { id: "1", name: "Saç Kesimi", subcategoryId: "1" },
      { id: "2", name: "Masaj", subcategoryId: null },
    ],
  };
  expect(
    categoryOptions(sector, " KADIN kuaforu ").map((x) => x.field),
  ).toEqual(["subcategoryId", "serviceTypeId"]);
  expect(categoryOptions(sector, "sac kesimi")).toEqual([
    { field: "serviceTypeId", id: "1", label: "Saç Kesimi · Kadın Kuaförü" },
  ]);
  expect(categoryOptions(sector, "spor")).toEqual([]);
  expect(categoryOptions(sector, "")).toHaveLength(3);
});
