import type { Prisma } from "@prisma/client";
import type { PrismaService } from "../database/prisma.service.js";
import {
  visualCosmeticServiceTerm,
  visualTargetCosmeticServiceTerm,
  type VisualArea,
  type VisualExpertOptions,
} from "@beauty-platform/types";
import { publicPortfolio } from "../discovery/public-portfolio.js";

// Established discovery-key folding for the closed Turkish/English vocabulary.
function cosmeticKey(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/ı/g, "i")
    .trim();
}
const categories = {
  HAIR: [
    "sac",
    "sac bakimi",
    "kuafor",
    "kadin kuaforu",
    "erkek berberi",
    "berber",
    "unisex kuafor",
    "sac hizmetleri",
    "sac tasarimi",
    "sac renklendirme",
    "renklendirme",
    "sac kaynak",
    "guzellik salonu",
  ],
  SKIN: ["cilt", "cilt bakimi", "yuz bakimi", "guzellik salonu"],
  NAIL: [
    "tirnak",
    "tirnak bakimi",
    "el ve ayak bakimi",
    "nail art",
    "guzellik salonu",
  ],
};
const targetOnlyCategories = {
  HAIR: [
    "sakal",
    "sakal tasarimi",
    "sac ve sakal",
    "sac ve sakal tasarimi",
    "erkek kuaforu",
  ],
  SKIN: [
    "kas",
    "kirpik",
    "kas kirpik",
    "kas ve kirpik",
    "kas tasarimi",
    "kirpik tasarimi",
    "kas ve kirpik tasarimi",
  ],
  NAIL: [],
};
export function isCosmeticExpertAppointment(
  area: VisualArea,
  service: {
    name: string;
    category: { name: string; isActive: boolean };
    platformCategory: { key: string; isActive: boolean } | null;
  },
) {
  return Boolean(
    visualTargetCosmeticServiceTerm(area, service.name) &&
    service.category.isActive &&
    [...categories[area], ...targetOnlyCategories[area]].includes(
      cosmeticKey(service.category.name),
    ) &&
    (!service.platformCategory ||
      (service.platformCategory.isActive &&
        ["beauty", "guzellik"].includes(
          cosmeticKey(service.platformCategory.key),
        ))),
  );
}

const LIMIT = 40;

// Only public, verified businesses, active explicit service assignments and
// active branch assignments. Never infer a medical credential from a business
// verification or staff portfolio. This is a bounded cosmetic catalogue lookup,
// not a provider call, medical referral, result prediction or claimed availability.
export async function cosmeticExpertOptions(
  tx: PrismaService,
  area: VisualArea,
  sessionId: string,
  query: string,
  acceptsTitle: ((name: string) => boolean) | undefined = undefined,
  customerSelectedTarget = false,
): Promise<VisualExpertOptions> {
  const normalizeTerm = customerSelectedTarget
    ? visualTargetCosmeticServiceTerm
    : visualCosmeticServiceTerm;
  const term = normalizeTerm(area, query);
  const base = {
    area,
    sessionId,
    serviceTerm: term ?? null,
    truncated: false,
    items: [],
  };
  if (!term || (acceptsTitle && !acceptsTitle(term)))
    return { ...base, status: "CONSULTATION_UNCLEAR" };
  const categoryNames =
    customerSelectedTarget && !visualCosmeticServiceTerm(area, term)
      ? [...categories[area], ...targetOnlyCategories[area]]
      : categories[area];
  const db = tx as unknown as Pick<
    Prisma.TransactionClient,
    "staffProfileService" | "appointment" | "staffRating"
  >;
  const candidates = await db.staffProfileService.findMany({
    where: {
      isActive: true,
      service: {
        searchName: cosmeticKey(term),
        isActive: true,
        isBookable: true,
        category: { isActive: true, searchName: { in: categoryNames } },
        business: { status: "ACTIVE", isPublic: true, isVerified: true },
        OR: [
          {
            platformCategoryId: null,
            platformSubcategoryId: null,
            platformServiceTypeId: null,
          },
          {
            platformCategory: {
              isActive: true,
              key: { in: ["beauty", "guzellik", "BEAUTY", "GUZELLIK"] },
            },
            AND: [
              {
                OR: [
                  { platformSubcategoryId: null },
                  { platformSubcategory: { isActive: true } },
                ],
              },
              {
                OR: [
                  { platformServiceTypeId: null },
                  { platformServiceType: { isActive: true } },
                ],
              },
            ],
          },
        ],
      },
      staff: {
        isActive: true,
        acceptsBookings: true,
        locations: { some: { location: { isActive: true } } },
      },
    },
    orderBy: [{ businessId: "asc" }, { staffId: "asc" }, { serviceId: "asc" }],
    take: LIMIT + 1,
    select: {
      businessId: true,
      staffId: true,
      serviceId: true,
      service: {
        select: {
          name: true,
          business: { select: { name: true, discoveryRatingsHidden: true } },
          platformCategoryId: true,
          platformSubcategory: { select: { categoryId: true } },
          platformServiceType: { select: { categoryId: true } },
        },
      },
      staff: {
        select: {
          displayName: true,
          portfolioLinks: true,
          portfolioApprovedAt: true,
          portfolioApprovedBy: true,
          locations: {
            where: { location: { isActive: true } },
            orderBy: { locationId: "asc" },
            take: 10,
            select: { location: { select: { city: true } } },
          },
        },
      },
    },
  });
  const valid = candidates
    .slice(0, LIMIT)
    .filter(
      (row) =>
        normalizeTerm(area, row.service.name) === term &&
        (!acceptsTitle || acceptsTitle(row.service.name)) &&
        (!row.service.platformSubcategory ||
          row.service.platformSubcategory.categoryId ===
            row.service.platformCategoryId) &&
        (!row.service.platformServiceType ||
          row.service.platformServiceType.categoryId ===
            row.service.platformCategoryId) &&
        row.staff.locations.length > 0,
    );
  if (!valid.length)
    return {
      ...base,
      status: "NO_MATCH",
      truncated: candidates.length > LIMIT,
    };
  const completed = await db.appointment.groupBy({
    by: ["businessId", "staffId", "serviceId"],
    where: {
      status: "COMPLETED",
      OR: valid.map(({ businessId, staffId, serviceId }) => ({
        businessId,
        staffId,
        serviceId,
      })),
    },
    _count: { _all: true },
  });
  const ratingScopes = valid
    .filter((row) => !row.service.business.discoveryRatingsHidden)
    .map(({ businessId, staffId }) => ({
      businessId,
      staffId,
      appointment: { status: "COMPLETED" as const, staffId },
    }));
  const ratings = ratingScopes.length
    ? await db.staffRating.groupBy({
        by: ["businessId", "staffId"],
        where: {
          score: { gte: 1, lte: 5 },
          OR: ratingScopes,
          staff: {
            business: {
              status: "ACTIVE",
              isVerified: true,
              isPublic: true,
              discoveryRatingsHidden: false,
            },
          },
        },
        _count: { _all: true },
        _avg: { score: true },
      })
    : [];
  const items = valid.map((row) => {
    const rating = ratings.find(
      (r) => r.businessId === row.businessId && r.staffId === row.staffId,
    );
    return {
      businessId: row.businessId,
      businessName: row.service.business.name,
      serviceId: row.serviceId,
      serviceName: row.service.name,
      staffId: row.staffId,
      staffName: row.staff.displayName,
      completedAppointments:
        completed.find(
          (r) =>
            r.businessId === row.businessId &&
            r.staffId === row.staffId &&
            r.serviceId === row.serviceId,
        )?._count._all ?? 0,
      rating:
        !row.service.business.discoveryRatingsHidden &&
        rating &&
        rating._avg.score !== null &&
        rating._count._all > 0
          ? { average: rating._avg.score, count: rating._count._all }
          : null,
      approvedPortfolioCount: publicPortfolio(row.staff).length,
      cities: [
        ...new Set(
          row.staff.locations
            .map((l) => l.location.city)
            .filter((city): city is string => !!city),
        ),
      ].sort(),
    };
  });
  // Rank only the bounded verified candidate set by documented service
  // experience, never by fabricated AI or clinical suitability scores.
  items.sort(
    (a, b) =>
      b.completedAppointments - a.completedAppointments ||
      (b.rating?.count ?? 0) - (a.rating?.count ?? 0) ||
      b.approvedPortfolioCount - a.approvedPortfolioCount ||
      a.businessId.localeCompare(b.businessId) ||
      a.staffId.localeCompare(b.staffId),
  );
  return {
    ...base,
    status: "OPTIONS",
    truncated: candidates.length > LIMIT || items.length > 12,
    items: items.slice(0, 12),
  };
}
