import { describe, expect, it, vi } from "vitest";
import { DiscoveryAvailabilityService } from "./discovery-availability.service.js";
import type { SearchCandidate } from "./search-provider.js";

const candidate: SearchCandidate = {
  id: "business-a",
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
  categories: [],
  services: [],
  staff: [],
  ratings: [],
  nextAvailabilityAt: null,
  availableStaffIds: [],
};

describe("DiscoveryAvailabilityService", () => {
  it("reuses authoritative availability and excludes unavailable candidates", async () => {
    const calculate = vi
      .fn()
      .mockResolvedValueOnce([
        {
          startsAt: "2026-10-01T09:00:00.000Z",
          endsAt: "2026-10-01T09:30:00.000Z",
          staffId: "staff-a",
        },
      ])
      .mockResolvedValueOnce([]);
    const service = new DiscoveryAvailabilityService({ calculate } as never);
    const result = await service.resolve(
      [candidate, { ...candidate, id: "business-b" }],
      {
        serviceId: "service-a",
        availableFrom: "2026-10-01T08:00:00.000Z",
        availableTo: "2026-10-01T10:00:00.000Z",
      },
    );
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      id: "business-a",
      nextAvailabilityAt: "2026-10-01T09:00:00.000Z",
      availableStaffIds: ["staff-a"],
    });
    expect(calculate).toHaveBeenCalledWith(
      expect.objectContaining({
        businessId: "business-a",
        serviceId: "service-a",
      }),
    );
  });
});

it("does not recommend a salon when only an unqualified professional has slots", async () => {
  const calculate = vi.fn().mockResolvedValue([
    {
      startsAt: "2026-10-01T09:00:00Z",
      endsAt: "2026-10-01T09:30:00Z",
      staffId: "other-staff",
    },
  ]);
  const service = new DiscoveryAvailabilityService({ calculate } as never);
  expect(
    await service.resolve([candidate], {
      professionalSkill: "balayage",
      serviceId: "service-a",
      availableFrom: "2026-10-01T08:00:00Z",
      availableTo: "2026-10-01T10:00:00Z",
    }),
  ).toEqual([]);
});

describe("professional slot identity", () => {
  const qualified = {
    ...candidate,
    staff: [
      {
        id: "staff-a",
        displayName: "Selected professional",
        title: null,
        serviceIds: ["service-a"],
        completedAppointments: 5,
      },
      {
        id: "staff-b",
        displayName: "Other service",
        title: null,
        serviceIds: ["service-b"],
        completedAppointments: 5,
      },
    ],
  };
  const range = {
    serviceId: "service-a",
    availableFrom: "2026-10-01T08:00:00Z",
    availableTo: "2026-10-01T10:00:00Z",
  };
  const slot = (staffId: string, startsAt = "2026-10-01T09:00:00Z") => ({
    staffId,
    startsAt,
    endsAt: "2026-10-01T09:30:00Z",
  });

  it("does not substitute another staff member for a named professional", async () => {
    const calculate = vi.fn().mockResolvedValue([slot("other-staff")]);
    const service = new DiscoveryAvailabilityService({ calculate } as never);
    expect(
      await service.resolve([qualified], {
        ...range,
        professional: "Selected professional",
      }),
    ).toEqual([]);
  });

  it("requires the exact requested professional ID", async () => {
    const calculate = vi.fn().mockResolvedValue([slot("staff-a")]);
    const service = new DiscoveryAvailabilityService({ calculate } as never);
    expect(
      await service.resolve([qualified], {
        ...range,
        professionalId: "staff-b",
      }),
    ).toEqual([]);
  });

  it("excludes slots for staff assigned only to another service", async () => {
    const calculate = vi.fn().mockResolvedValue([slot("staff-b")]);
    const service = new DiscoveryAvailabilityService({ calculate } as never);
    expect(
      await service.resolve([qualified], {
        ...range,
        verifiedResultSkill: "balayage",
      }),
    ).toEqual([]);
  });

  it("returns the earliest valid slot and only eligible professional IDs", async () => {
    const calculate = vi
      .fn()
      .mockResolvedValue([
        slot("staff-a"),
        slot("staff-b", "2026-10-01T08:00:00Z"),
        slot("staff-a", "2026-10-01T08:30:00Z"),
        slot("staff-a", "2026-10-01T09:45:00Z"),
      ]);
    const service = new DiscoveryAvailabilityService({ calculate } as never);
    expect(
      await service.resolve([qualified], {
        ...range,
        professionalSkill: "balayage",
      }),
    ).toMatchObject([
      {
        nextAvailabilityAt: "2026-10-01T08:30:00Z",
        availableStaffIds: ["staff-a"],
      },
    ]);
  });
});
it("finds the next local day within a UTC-bounded availability window", async () => {
  const calculate = vi
    .fn()
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        startsAt: "2026-10-01T21:30:00Z",
        endsAt: "2026-10-01T22:00:00Z",
        staffId: "staff-a",
      },
    ]);
  const service = new DiscoveryAvailabilityService({ calculate } as never);
  const rows = await service.resolve(
    [{ ...candidate, timezone: "Europe/Istanbul" }],
    {
      serviceId: "service-a",
      availableFrom: "2026-10-01T20:30:00Z",
      availableTo: "2026-10-01T22:30:00Z",
    },
  );
  expect(calculate.mock.calls.map(([request]) => request.date)).toEqual([
    "2026-10-01",
    "2026-10-02",
  ]);
  expect(rows[0]?.nextAvailabilityAt).toBe("2026-10-01T21:30:00Z");
});

it("uses the business day rather than the date written in the input offset", async () => {
  const calculate = vi.fn().mockResolvedValue([]);
  const service = new DiscoveryAvailabilityService({ calculate } as never);
  await service.resolve([{ ...candidate, timezone: "Europe/Istanbul" }], {
    serviceId: "service-a",
    availableFrom: "2026-10-01T21:30:00Z",
    availableTo: "2026-10-01T22:15:00Z",
  });
  expect(calculate).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ date: "2026-10-02" }),
  );
});
