/* eslint-disable @typescript-eslint/consistent-type-imports */
import { Injectable } from "@nestjs/common";
import type { DiscoverySearchQuery } from "@beauty-platform/types";
import { AvailabilityService } from "../appointments/availability.service.js";
import type { SearchCandidate } from "./search-provider.js";

@Injectable()
export class DiscoveryAvailabilityService {
  constructor(private readonly availability: AvailabilityService) {}
  async resolve(
    candidates: SearchCandidate[],
    query: DiscoverySearchQuery,
  ): Promise<SearchCandidate[]> {
    if (!query.availableFrom || !query.availableTo || !query.serviceId)
      return candidates;
    const result: SearchCandidate[] = [];
    for (let index = 0; index < candidates.length; index += 10) {
      const batch = candidates.slice(index, index + 10);
      const resolved = await Promise.all(
        batch.map(async (candidate) => {
          try {
            const slots = await this.availability.calculate({
              businessId: candidate.id,
              serviceId: query.serviceId!,
              staffMemberId: query.professionalId,
              locationId: query.locationId,
              date: query.availableFrom!.slice(0, 10),
            });
            const from = new Date(query.availableFrom!).getTime();
            const to = new Date(query.availableTo!).getTime();
            const requiresProfessional = Boolean(
              query.professionalId ||
              query.professional ||
              query.professionalSkill ||
              query.verifiedResultSkill ||
              query.entityType === "PROFESSIONAL",
            );
            const eligibleStaffIds = new Set(
              candidate.staff
                .filter(
                  (staff) =>
                    (!query.professionalId ||
                      staff.id === query.professionalId) &&
                    staff.serviceIds.includes(query.serviceId!),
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
