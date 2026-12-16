/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it } from "vitest";
import { DatabaseSearchProvider } from "./database-search.provider.js";
describe("DatabaseSearchProvider", () => {
  it("always enforces public active visibility and typed filters", async () => {
    let query: any;
    const provider = new DatabaseSearchProvider({
      business: {
        findMany: async (q: any) => {
          query = q;
          return [];
        },
      },
    } as any);
    await provider.searchCandidates({
      query: "saç",
      city: "İstanbul",
      district: "Şişli",
      categoryId: "cat",
      serviceId: "svc",
      minPrice: 10,
      maxPrice: 1000,
      verifiedOnly: true,
    });
    expect(query.where).toMatchObject({
      isPublic: true,
      status: "ACTIVE",
      isVerified: true,
    });
    expect(query.where.OR).toBeDefined();
    expect(query.where.AND).toHaveLength(2);
    expect(query.where.serviceCategories.some).toMatchObject({ id: "cat" });
    expect(query.where.services.some).toMatchObject({
      id: "svc",
      price: { gte: 10, lte: 1000 },
    });
    expect(query.take).toBe(100);
    expect(query.select.staff.where).toMatchObject({
      isActive: true,
      acceptsBookings: true,
    });
  });
  it("projects only active public-safe related data", async () => {
    const provider = new DatabaseSearchProvider({
      business: {
        findMany: async () => [
          {
            id: "b",
            name: "Salon",
            slug: "salon",
            description: null,
            logoUrl: null,
            city: null,
            district: null,
            latitude: null,
            longitude: null,
            isVerified: false,
            locations: [],
            serviceCategories: [],
            services: [],
            staff: [],
            reviews: [],
            privateNotes: "never expose",
          },
        ],
      },
    } as any);
    const result = await provider.searchCandidates({});
    expect(result[0]).not.toHaveProperty("privateNotes");
  });
});

it("requires a single bookable professional to meet the requested identity, skill and service", async () => {
  let query: any;
  const provider = new DatabaseSearchProvider({
    business: { findMany: async (args: any) => ((query = args), []) },
  } as any);
  await provider.searchCandidates({
    professionalId: "staff-a",
    professionalSkill: "colour",
    serviceTypeId: "colour-service",
    serviceId: "service-a",
    currency: "try",
    maxPrice: 500,
  });
  expect(query.where.staff.some).toEqual(query.select.staff.where);
  expect(query.where.staff.some).toMatchObject({
    id: "staff-a",
    isActive: true,
    acceptsBookings: true,
    serviceTypeAssignments: {
      some: {
        isActive: true,
        skills: { has: "colour" },
        serviceTypeId: "colour-service",
      },
    },
    services: {
      some: {
        isActive: true,
        service: { id: "service-a", currency: "TRY", price: { lte: 500 } },
      },
    },
  });
});

it("requires an active professional profile with verified evidence for the exact requested result", async () => {
  let query: any;
  const provider = new DatabaseSearchProvider({
    business: {
      findMany: async (args: any) => {
        query = args;
        return [];
      },
    },
  } as any);
  const result = await provider.searchCandidates({
    service: "colour",
    verifiedResultSkill: "BALAYAGE",
    city: "Istanbul",
    maxPrice: 500,
  });
  expect(result).toEqual([]);
  expect(query.where).toMatchObject({ isPublic: true, status: "ACTIVE" });
  expect(query.where.staff.some).toEqual(query.select.staff.where);
  expect(query.where.staff.some).toMatchObject({
    intelligenceProfile: {
      is: {
        status: "ACTIVE",
        skills: {
          some: {
            status: "ACTIVE",
            skillCode: "BALAYAGE",
            verifiedResultCount: { gt: 0 },
            evidence: { some: { sourceType: "RESULT_VERIFIED" } },
          },
        },
      },
    },
    services: {
      some: {
        isActive: true,
        service: { searchName: { contains: "colour" }, price: { lte: 500 } },
      },
    },
  });
  expect(query.select.staff.select).not.toHaveProperty("intelligenceProfile");
});

it("restricts named service discovery to active categories and assigned bookable staff", async () => {
  let query: any;
  const provider = new DatabaseSearchProvider({
    business: { findMany: async (args: any) => ((query = args), []) },
  } as any);
  await provider.searchCandidates({
    service: "saç bakımı",
    entityType: "SERVICE",
  });
  expect(query.where.services.some).toMatchObject({
    isActive: true,
    isBookable: true,
    category: { isActive: true },
    searchName: { contains: "sac bakimi" },
  });
  expect(query.select.staff.where.services.some).toMatchObject({
    isActive: true,
    service: query.where.services.some,
  });
});
