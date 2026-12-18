import { expect, it, vi } from "vitest";
import { cosmeticExpertOptions } from "./visual-expert-options.js";
import { VisualMatchesService } from "./visual-matches.service.js";

const candidate = (name: string, hidden = false) => ({
  businessId: "business",
  staffId: "staff",
  serviceId: "service",
  service: {
    name,
    business: { name: "Synthetic Salon", discoveryRatingsHidden: hidden },
    platformCategoryId: null,
    platformSubcategory: null,
    platformServiceType: null,
  },
  staff: {
    displayName: "Synthetic Professional",
    portfolioLinks: ["https://example.test/fixture"],
    portfolioApprovedAt: null,
    portfolioApprovedBy: null,
    locations: [{ location: { city: "Test" } }],
  },
});
function fixture(row = candidate("saç kesimi")) {
  const db = {
    staffProfileService: { findMany: vi.fn().mockResolvedValue([row]) },
    appointment: {
      groupBy: vi
        .fn()
        .mockResolvedValue([
          {
            businessId: "business",
            staffId: "staff",
            serviceId: "service",
            _count: { _all: 3 },
          },
        ]),
    },
    staffRating: {
      groupBy: vi
        .fn()
        .mockResolvedValue([
          {
            businessId: "business",
            staffId: "staff",
            _avg: { score: 4 },
            _count: { _all: 2 },
          },
        ]),
    },
  };
  return db;
}
it.each([
  ["HAIR", "saç kesimi"],
  ["SKIN", "cilt bakımı"],
  ["NAIL", "manikür"],
] as const)(
  "uses current assigned %s professionals and real evidence without rating or portfolio inventions",
  async (area, name) => {
    const db = fixture(candidate(name));
    const result = await cosmeticExpertOptions(
      db as never,
      area,
      "session",
      name,
    );
    expect(result).toMatchObject({
      status: "OPTIONS",
      area,
      serviceTerm: name,
      items: [
        {
          staffId: "staff",
          serviceName: name,
          completedAppointments: 3,
          rating: { average: 4, count: 2 },
          approvedPortfolioCount: 0,
          cities: ["Test"],
        },
      ],
    });
    expect(db.staffProfileService.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 41,
        where: expect.objectContaining({
          isActive: true,
          service: expect.objectContaining({
            isActive: true,
            isBookable: true,
            business: { status: "ACTIVE", isPublic: true, isVerified: true },
          }),
          staff: expect.objectContaining({
            isActive: true,
            acceptsBookings: true,
          }),
        }),
      }),
    );
    expect(db.appointment.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: "COMPLETED",
          OR: [
            { businessId: "business", staffId: "staff", serviceId: "service" },
          ],
        },
      }),
    );
    expect(db.staffRating.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            {
              businessId: "business",
              staffId: "staff",
              appointment: { status: "COMPLETED", staffId: "staff" },
            },
          ],
        }),
      }),
    );
    expect(JSON.stringify(result)).not.toContain("example.test");
  },
);
it("respects hidden ratings, rejects medical, cross-area, and mismatched titles before projection", async () => {
  const db = fixture(candidate("manikür", true));
  const hidden = await cosmeticExpertOptions(
    db as never,
    "NAIL",
    "session",
    "manikür",
  );
  expect(hidden.items[0]?.rating).toBeNull();
  expect(db.staffRating.groupBy).not.toHaveBeenCalled();
  const noQuery = fixture();
  for (const query of [
    "dudak dolgusu",
    "burun estetiği",
    "akne tedavisi",
    "manikür",
  ])
    expect(
      (await cosmeticExpertOptions(noQuery as never, "SKIN", "session", query))
        .status,
    ).toBe("CONSULTATION_UNCLEAR");
  expect(noQuery.staffProfileService.findMany).not.toHaveBeenCalled();
  const wrong = fixture(candidate("cilt bakımı enjeksiyon"));
  expect(
    (
      await cosmeticExpertOptions(
        wrong as never,
        "SKIN",
        "session",
        "cilt bakımı",
      )
    ).items,
  ).toEqual([]);
  expect(wrong.appointment.groupBy).not.toHaveBeenCalled();
  const gated = fixture();
  expect(
    (
      await cosmeticExpertOptions(
        gated as never,
        "HAIR",
        "session",
        "saç kesimi",
        () => false,
      )
    ).status,
  ).toBe("CONSULTATION_UNCLEAR");
  expect(gated.staffProfileService.findMany).not.toHaveBeenCalled();
});
it("rechecks report owner/area before directory query and rejects missing provider or unsafe report", async () => {
  const db = {
    ...fixture(candidate("cilt bakımı")),
    $transaction: vi.fn(async (callback: (tx: unknown) => unknown) =>
      callback(db),
    ),
    $queryRawUnsafe: vi.fn(),
  };
  const visual = { get: vi.fn().mockRejectedValue(new Error("not owned")) };
  const service = new VisualMatchesService(
    db as never,
    visual as never,
    {} as never,
  );
  const owner = { id: "owner" } as never;
  await expect(service.experts(owner, "session", "SKIN")).rejects.toThrow(
    "not owned",
  );
  expect(visual.get).toHaveBeenCalledWith(owner, "session", db, "SKIN");
  expect(db.staffProfileService.findMany).not.toHaveBeenCalled();
  visual.get.mockResolvedValue({
    status: "PLAN",
    provider: null,
    model: null,
    attempts: 1,
  });
  await expect(service.experts(owner, "session", "SKIN")).rejects.toThrow(
    "VISUAL_PLAN_REQUIRED",
  );
  expect(db.staffProfileService.findMany).not.toHaveBeenCalled();
  visual.get.mockResolvedValue({
    status: "PLAN",
    provider: "OPENAI",
    model: "synthetic",
    attempts: 1,
    output: {
      status: "PLAN",
      observations: ["fixture"],
      questions: [],
      steps: ["fixture"],
      searchQuery: "cilt bakımı",
      limitations: ["fixture"],
    },
  });
  expect(
    (await service.experts(owner, "session", "SKIN")).items[0]?.staffId,
  ).toBe("staff");
});
