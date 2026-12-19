import { Inject, Injectable } from "@nestjs/common";
import type { DiscoverySearchQuery } from "@beauty-platform/types";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import type { SearchCandidate, SearchProvider } from "./search-provider.js";
import { discoverySearchKey } from "@beauty-platform/types";
import { publicPortfolio } from "./public-portfolio.js";
interface DatabaseBusinessRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  coverImageUrl?: string | null;
  logoUrl: string | null;
  city: string | null;
  timezone: string;
  district: string | null;
  latitude: unknown | null;
  longitude: unknown | null;
  isVerified: boolean;
  locations: {
    id: string;
    name: string;
    city: string;
    district: string | null;
    latitude: unknown | null;
    longitude: unknown | null;
  }[];
  serviceCategories: { id: string; name: string; slug: string }[];
  services: {
    id: string;
    name: string;
    price: unknown;
    currency: string;
    durationMinutes: number;
  }[];
  staff: {
    id: string;
    displayName: string;
    title: string | null;
    portfolioLinks?: string[];
    portfolioApprovedAt?: Date | null;
    portfolioApprovedBy?: string | null;
    services: { serviceId: string }[];
    _count: { appointments: number };
  }[];
  reviews: { rating: number }[];
  discoveryRatingsHidden: boolean;
}
function numericCoordinate(value: unknown) {
  return value === null ? null : Number(value);
}

function containsSearch(value: string) {
  return { contains: discoverySearchKey(value).replace(/[\\%_]/g, "\\$&") };
}

@Injectable()
export class DatabaseSearchProvider implements SearchProvider {
  readonly name = "DATABASE";
  constructor(@Inject(PRISMA_SERVICE) private readonly db: PrismaService) {}
  async health() {
    return { available: true };
  }
  async searchCandidates(q: DiscoverySearchQuery): Promise<SearchCandidate[]> {
    const text = q.query && discoverySearchKey(q.query);
    const price: Record<string, number> = {};
    if (q.minPrice !== undefined) price.gte = q.minPrice;
    if (q.maxPrice !== undefined) price.lte = q.maxPrice;
    const duration: Record<string, number> = {};
    if (q.minDurationMinutes !== undefined) duration.gte = q.minDurationMinutes;
    if (q.maxDurationMinutes !== undefined) duration.lte = q.maxDurationMinutes;
    // Explicit catalogue filters must remain valid after a category is
    // unpublished. They also need an active, accepting staff/service assignment,
    // independently of the business verification badge.
    const exactCatalogue =
      q.serviceTypeId !== undefined || q.subcategoryId !== undefined;
    const serviceWhere: Record<string, unknown> = {
      isActive: true,
      isBookable: true,
      category: { isActive: true },
      ...(q.serviceId ? { id: q.serviceId } : {}),
      ...(q.currency ? { currency: q.currency.toUpperCase() } : {}),
      ...(q.subcategoryId
        ? {
            platformSubcategoryId: q.subcategoryId,
            platformSubcategory: {
              isActive: true,
              category: { isActive: true },
            },
          }
        : {}),
      ...(q.serviceTypeId
        ? {
            platformServiceTypeId: q.serviceTypeId,
            platformServiceType: {
              isActive: true,
              category: { isActive: true },
              OR: [
                { subcategoryId: null },
                { subcategory: { isActive: true } },
              ],
            },
          }
        : {}),
      ...(exactCatalogue
        ? {
            staffProfiles: {
              some: {
                isActive: true,
                staff: { isActive: true, acceptsBookings: true },
              },
            },
          }
        : {}),
      ...(q.capability
        ? {
            platformCategory: {
              capabilities: { some: { capability: q.capability } },
            },
          }
        : {}),
      ...(q.service ? { searchName: containsSearch(q.service) } : {}),
      ...(Object.keys(price).length ? { price } : {}),
      ...(Object.keys(duration).length ? { durationMinutes: duration } : {}),
    };
    const needsServiceFilter =
      q.serviceId !== undefined ||
      q.currency !== undefined ||
      q.subcategoryId !== undefined ||
      q.serviceTypeId !== undefined ||
      q.capability !== undefined ||
      q.service !== undefined ||
      Object.keys(price).length > 0 ||
      Object.keys(duration).length > 0;
    const staffWhere = {
      isActive: true,
      acceptsBookings: true,
      ...(q.professionalId ? { id: q.professionalId } : {}),
      ...(q.professional ? { searchName: containsSearch(q.professional) } : {}),
      ...(q.professionalSkill
        ? {
            serviceTypeAssignments: {
              some: {
                isActive: true,
                skills: { has: q.professionalSkill },
                ...(q.serviceTypeId ? { serviceTypeId: q.serviceTypeId } : {}),
              },
            },
          }
        : {}),
      ...(q.verifiedResultSkill
        ? {
            intelligenceProfile: {
              is: {
                status: "ACTIVE",
                skills: {
                  some: {
                    status: "ACTIVE",
                    skillCode: q.verifiedResultSkill,
                    verifiedResultCount: { gt: 0 },
                    evidence: { some: { sourceType: "RESULT_VERIFIED" } },
                  },
                },
              },
            },
          }
        : {}),
      ...(exactCatalogue ||
      q.serviceId ||
      (q.service && q.entityType === "SERVICE") ||
      q.verifiedResultSkill ||
      (q.professionalSkill && needsServiceFilter)
        ? { services: { some: { isActive: true, service: serviceWhere } } }
        : {}),
    };
    const where: Record<string, unknown> = {
      isPublic: true,
      status: "ACTIVE",
      ...(q.countryCode ? { country: q.countryCode.toUpperCase() } : {}),
      ...(q.businessId ? { id: q.businessId } : {}),
      ...(q.business ? { searchName: containsSearch(q.business) } : {}),
      ...(q.verifiedOnly ? { isVerified: true } : {}),
      ...(q.entityType === "SERVICE"
        ? { services: { some: serviceWhere } }
        : {}),
      ...(exactCatalogue ||
      q.entityType === "PROFESSIONAL" ||
      q.professionalSkill ||
      q.verifiedResultSkill ||
      q.professionalId ||
      q.professional
        ? { staff: { some: staffWhere } }
        : {}),
      ...(needsServiceFilter ? { services: { some: serviceWhere } } : {}),
      ...(q.categoryId
        ? { serviceCategories: { some: { id: q.categoryId, isActive: true } } }
        : {}),
      ...(q.locationId
        ? { locations: { some: { id: q.locationId, isActive: true } } }
        : {}),
      ...(q.location
        ? {
            locations: {
              some: {
                searchName: containsSearch(q.location),
                isActive: true,
              },
            },
          }
        : {}),
      ...(text
        ? {
            OR: [
              { searchName: containsSearch(text) },
              { searchDescription: containsSearch(text) },
              {
                services: {
                  some: {
                    searchName: containsSearch(text),
                    isActive: true,
                  },
                },
              },
              {
                serviceCategories: {
                  some: {
                    searchName: containsSearch(text),
                    isActive: true,
                  },
                },
              },
              {
                staff: {
                  some: {
                    searchName: containsSearch(text),
                    isActive: true,
                  },
                },
              },
              {
                locations: {
                  some: {
                    searchName: containsSearch(text),
                    isActive: true,
                  },
                },
              },
            ],
          }
        : {}),
    };
    const locationFilters: Record<string, unknown>[] = [];
    const cityKey = discoverySearchKey(q.city);
    if (cityKey)
      locationFilters.push({
        OR: [
          { searchCity: cityKey },
          {
            locations: {
              some: {
                searchCity: cityKey,
                isActive: true,
              },
            },
          },
        ],
      });
    if (q.district)
      locationFilters.push({
        OR: [
          { searchDistrict: discoverySearchKey(q.district) },
          {
            locations: {
              some: {
                searchDistrict: discoverySearchKey(q.district),
                isActive: true,
              },
            },
          },
        ],
      });
    if (
      q.latitude !== undefined &&
      q.longitude !== undefined &&
      q.radiusKm !== undefined
    ) {
      const latitudeDelta = q.radiusKm / 111.32;
      const longitudeScale = Math.max(
        0.01,
        Math.cos((q.latitude * Math.PI) / 180),
      );
      const longitudeDelta = q.radiusKm / (111.32 * longitudeScale);
      const longitudeLow = q.longitude - longitudeDelta;
      const longitudeHigh = q.longitude + longitudeDelta;
      const longitudeBounds =
        longitudeDelta >= 180
          ? {}
          : longitudeLow < -180
            ? {
                OR: [
                  { longitude: { gte: longitudeLow + 360 } },
                  { longitude: { lte: longitudeHigh } },
                ],
              }
            : longitudeHigh > 180
              ? {
                  OR: [
                    { longitude: { gte: longitudeLow } },
                    { longitude: { lte: longitudeHigh - 360 } },
                  ],
                }
              : {
                  longitude: { gte: longitudeLow, lte: longitudeHigh },
                };
      const coordinateBounds = {
        latitude: {
          gte: Math.max(-90, q.latitude - latitudeDelta),
          lte: Math.min(90, q.latitude + latitudeDelta),
        },
        ...longitudeBounds,
      };
      locationFilters.push({
        OR: [
          coordinateBounds,
          {
            locations: {
              some: { ...coordinateBounds, isActive: true },
            },
          },
        ],
      });
    }
    if (locationFilters.length) where.AND = locationFilters;
    if (q.category)
      where.serviceCategories = {
        some: {
          searchName: containsSearch(q.category),
          isActive: true,
        },
      };
    const rows: DatabaseBusinessRow[] = await this.db.business.findMany({
      where,
      take: 100,
      orderBy: { id: "asc" },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        logoUrl: true,
        coverImageUrl: true,
        city: true,
        timezone: true,
        district: true,
        latitude: true,
        longitude: true,
        isVerified: true,
        locations: {
          where: {
            isActive: true,
            ...(cityKey ? { searchCity: cityKey } : {}),
          },
          take: 10,
          orderBy: { id: "asc" },
          select: {
            id: true,
            name: true,
            city: true,
            district: true,
            latitude: true,
            longitude: true,
          },
        },
        serviceCategories: {
          where: { isActive: true },
          select: { id: true, name: true, slug: true },
        },
        services: {
          where: serviceWhere,
          take: 10,
          orderBy: [{ price: "asc" }, { id: "asc" }],
          select: {
            id: true,
            name: true,
            price: true,
            currency: true,
            durationMinutes: true,
          },
        },
        staff: {
          where: staffWhere,
          take: 20,
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: {
            id: true,
            displayName: true,
            title: true,
            portfolioLinks: true,
            portfolioApprovedAt: true,
            portfolioApprovedBy: true,
            services: {
              where: {
                isActive: true,
                ...(exactCatalogue ? { service: serviceWhere } : {}),
              },
              select: { serviceId: true },
            },
            _count: {
              select: { appointments: { where: { status: "COMPLETED" } } },
            },
          },
        },
        discoveryRatingsHidden: true,
        reviews: { select: { rating: true } },
      },
    });
    const ids = rows.flatMap((r) =>
      r.discoveryRatingsHidden ? [] : r.staff.map((s) => s.id),
    );
    const averages = ids.length
      ? await this.db.$queryRaw<
          {
            businessId: string;
            staffId: string;
            average: number;
            count: number;
          }[]
        >`
SELECT r."businessId",r."staffId",avg(r.score)::float8 AS average,count(*)::integer AS count
FROM "StaffRating" r JOIN "Appointment" a ON a.id=r."appointmentId" AND a."businessId"=r."businessId" AND a."staffId"=r."staffId"
WHERE r."staffId"=ANY(${ids}::text[]) AND a.status='COMPLETED'
GROUP BY r."businessId",r."staffId"`
      : [];
    const scores = new Map(
      averages.map(({ businessId, staffId, average, count }) => [
        JSON.stringify([businessId, staffId]),
        { average, count },
      ]),
    );
    return rows
      .map((r) => {
        const matchingBranch = cityKey ? r.locations[0] : undefined;
        return {
          id: r.id,
          name: r.name,
          slug: r.slug,
          description: r.description,
          logoUrl: r.logoUrl,
          coverImageUrl: r.coverImageUrl,
          timezone: r.timezone,
          city: matchingBranch?.city ?? r.city ?? r.locations[0]?.city ?? null,
          district: matchingBranch
            ? matchingBranch.district
            : (r.district ?? r.locations[0]?.district ?? null),
          latitude: numericCoordinate(
            matchingBranch ? matchingBranch.latitude : r.latitude,
          ),
          longitude: numericCoordinate(
            matchingBranch ? matchingBranch.longitude : r.longitude,
          ),
          isVerified: r.isVerified,
          locations: r.locations.map((location) => ({
            ...location,
            latitude: numericCoordinate(location.latitude),
            longitude: numericCoordinate(location.longitude),
          })),
          categories: r.serviceCategories,
          services: r.services
            .filter(
              (service) =>
                (!exactCatalogue && !q.verifiedResultSkill) ||
                r.staff.some((staff) =>
                  staff.services.some(
                    ({ serviceId }) => serviceId === service.id,
                  ),
                ),
            )
            .map((s) => ({ ...s, price: String(s.price) })),
          staff: r.staff.map(
            ({
              services,
              _count,
              portfolioLinks,
              portfolioApprovedAt,
              portfolioApprovedBy,
              ...staff
            }) => {
              const published = publicPortfolio({
                portfolioLinks,
                portfolioApprovedAt,
                portfolioApprovedBy,
              });
              return {
                ...staff,
                ...(published.length ? { portfolioLinks: published } : {}),
                staffRating: r.discoveryRatingsHidden
                  ? undefined
                  : scores.get(JSON.stringify([r.id, staff.id])),
                serviceIds: services.map((service) => service.serviceId),
                completedAppointments: _count.appointments,
              };
            },
          ),
          ratingsHidden: r.discoveryRatingsHidden,
          ratings: r.discoveryRatingsHidden
            ? []
            : r.reviews.map((x) => x.rating),
          nextAvailabilityAt: null,
          availableStaffIds: [],
        };
      })
      .filter(
        (candidate) =>
          ((!exactCatalogue && !q.verifiedResultSkill) ||
            candidate.services.length > 0) &&
          (!(q.service && q.entityType === "SERVICE") ||
            candidate.services.length > 0),
      );
  }
}
