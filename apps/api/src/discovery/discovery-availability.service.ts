/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Injectable, NotFoundException } from "@nestjs/common";
import { DateTime } from "luxon";
import type { DiscoverySearchQuery } from "@beauty-platform/types";
import { AvailabilityService } from "../appointments/availability.service.js";
import { discoverySearchKey } from "@beauty-platform/types";
import type { SearchCandidate } from "./search-provider.js";

export const MAX_DISCOVERY_AVAILABILITY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

@Injectable()
export class DiscoveryAvailabilityService {
  constructor(private readonly availability: AvailabilityService) {}
  async demandOpening(candidate: SearchCandidate, city: string) {
    const now = DateTime.utc();
    const local = now.setZone(candidate.timezone ?? "UTC");
    if (!local.isValid) return null;
    const matching = [];
    const locations = candidate.locations
      .filter(
        (location) =>
          discoverySearchKey(location.city) === discoverySearchKey(city),
      )
      .slice(0, 2);
    // Bound the search per candidate. The existing worker rechecks on later days.
    for (const service of candidate.services.slice(0, 2)) {
      const staff = candidate.staff
        .filter(({ serviceIds }) => serviceIds.includes(service.id))
        .slice(0, 2);
      const selection = locations.flatMap(({ id: locationId }) =>
        staff.map(({ id: staffMemberId }) => ({ locationId, staffMemberId })),
      );
      let next: { startsAt: string; staffId?: string | null } | undefined;
      for (let offset = 0; offset < 2 && !next; offset++) {
        const date = local.plus({ days: offset }).toISODate();
        if (!date) break;
        for (const scope of selection) {
          try {
            const slots = await this.availability.calculate(
              {
                ...scope,
                businessId: candidate.id,
                serviceId: service.id,
                date,
              },
              undefined,
              now,
            );
            const opening = slots.find(
              (slot) => slot.staffId === scope.staffMemberId,
            );
            if (opening && (!next || opening.startsAt < next.startsAt))
              next = opening;
          } catch (error) {
            if (!(error instanceof NotFoundException)) throw error;
          }
        }
      }
      if (next?.staffId)
        matching.push({
          service,
          startsAt: next.startsAt,
          staffId: next.staffId,
        });
    }
    if (!matching.length) return null;
    return {
      ...candidate,
      services: matching.map(({ service }) => service),
      availableStaffIds: [...new Set(matching.map(({ staffId }) => staffId))],
      nextAvailabilityAt: matching.map(({ startsAt }) => startsAt).sort()[0]!,
    };
  }
  async resolve(
    candidates: SearchCandidate[],
    query: DiscoverySearchQuery,
  ): Promise<SearchCandidate[]> {
    const { availableFrom, availableTo, serviceId } = query;
    if (!availableFrom || !availableTo || !serviceId) return candidates;
    const from = new Date(availableFrom).getTime();
    const to = new Date(availableTo).getTime();
    const requiresProfessional = Boolean(
      query.professionalId ||
      query.professional ||
      query.professionalSkill ||
      query.verifiedResultSkill ||
      query.entityType === "PROFESSIONAL",
    );
    const result: SearchCandidate[] = [];
    for (let index = 0; index < candidates.length; index += 10) {
      const batch = candidates.slice(index, index + 10);
      const resolved = await Promise.all(
        batch.map(async (candidate) => {
          try {
            const zone = candidate.timezone ?? "UTC";
            const first = DateTime.fromMillis(from, { zone }).startOf("day");
            const last = DateTime.fromMillis(to - 1, { zone }).startOf("day");
            if (!first.isValid || !last.isValid) return null;
            const slots = [];
            for (let day = first; day <= last; day = day.plus({ days: 1 })) {
              slots.push(
                ...(await this.availability.calculate({
                  businessId: candidate.id,
                  serviceId,
                  staffMemberId: query.professionalId,
                  locationId: query.locationId,
                  date: day.toFormat("yyyy-MM-dd"),
                })),
              );
            }
            const eligibleStaffIds = new Set(
              candidate.staff
                .filter(
                  (staff) =>
                    (!query.professionalId ||
                      staff.id === query.professionalId) &&
                    staff.serviceIds.includes(serviceId),
                )
                .map((staff) => staff.id),
            );
            const matching = slots
              .filter((slot) => {
                const startsAt = new Date(slot.startsAt).getTime();
                const endsAt = new Date(slot.endsAt).getTime();
                return (
                  startsAt >= from &&
                  endsAt <= to &&
                  startsAt < endsAt &&
                  (!requiresProfessional ||
                    (Boolean(slot.staffId) &&
                      eligibleStaffIds.has(slot.staffId!)))
                );
              })
              .sort(
                (left, right) =>
                  new Date(left.startsAt).getTime() -
                  new Date(right.startsAt).getTime(),
              );
            if (!matching.length) return null;
            return {
              ...candidate,
              nextAvailabilityAt: matching[0]!.startsAt,
              availableStaffIds: [
                ...new Set(
                  matching
                    .map((slot) => slot.staffId)
                    .filter((id): id is string => Boolean(id)),
                ),
              ],
            };
          } catch {
            return null;
          }
        }),
      );
      for (const item of resolved) if (item !== null) result.push(item);
    }
    return result;
  }
}
