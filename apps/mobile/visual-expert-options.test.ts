import { expect, it, vi } from "vitest";
import type {
  MvpCatalog,
  MvpVisualSession,
  VisualExpertOptions,
} from "@beauty-platform/types";
import { readExpertOptions, withExpertOption } from "./visual-expert-options";

const session: MvpVisualSession = {
  area: "SKIN",
  id: "session",
  status: "PLAN",
  provider: "OPENAI",
  model: "synthetic",
  attempts: 1,
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
  output: {
    status: "PLAN",
    observations: ["Synthetic"],
    questions: [],
    steps: ["Synthetic"],
    searchQuery: "cilt bakımı",
    limitations: ["Synthetic"],
  },
};
const item: VisualExpertOptions["items"][number] = {
  businessId: "business",
  businessName: "Salon",
  serviceId: "service",
  serviceName: "Cilt Bakımı",
  staffId: "staff",
  staffName: "Expert",
  completedAppointments: 3,
  rating: { average: 4, count: 2 },
  approvedPortfolioCount: 0,
  cities: ["Test"],
};
const result: VisualExpertOptions = {
  area: "SKIN",
  sessionId: "session",
  serviceTerm: "cilt bakımı",
  status: "OPTIONS",
  truncated: false,
  items: [item],
};
const catalog: MvpCatalog = {
  id: "business",
  name: "Salon",
  isVerified: true,
  services: [
    {
      id: "service",
      name: "Cilt Bakımı",
      price: "100",
      currency: "TRY",
      durationMinutes: 30,
    },
  ],
  locations: [{ id: "location", name: "Location", city: "Test" }],
  staff: [
    {
      id: "staff",
      displayName: "Expert",
      services: [{ serviceId: "service" }],
      locations: [{ locationId: "location" }],
    },
  ],
};
it("rejects altered area, report, service, evidence and duplicated professionals", () => {
  expect(readExpertOptions(result, session)).toEqual(result);
  for (const invalid of [
    { ...result, area: "NAIL" },
    { ...result, sessionId: "other" },
    { ...result, items: [item, item] },
    { ...result, items: [{ ...item, serviceName: "Dudak dolgusu" }] },
    { ...result, items: [{ ...item, completedAppointments: -1 }] },
    { ...result, items: [{ ...item, rating: { average: 99, count: 1 } }] },
  ])
    expect(() => readExpertOptions(invalid, session)).toThrow();
});
it("revalidates expert, catalog and report consent before opening the selected expert, never booking automatically", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(result)
    .mockResolvedValueOnce(catalog)
    .mockResolvedValueOnce(session);
  const choose = vi.fn(async () => {}),
    denied = vi.fn();
  await withExpertOption(
    { request } as never,
    session,
    item,
    () => true,
    denied,
    choose,
  );
  expect(choose).toHaveBeenCalledWith(catalog, "service", "staff");
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    "/mvp/v1/visual/sessions/session/experts?area=SKIN",
    "/mvp/v1/catalog/business",
    "/mvp/v1/visual/sessions/session?area=SKIN",
  ]);
  expect(denied).not.toHaveBeenCalled();
});
it.each(["removed", "unverified", "location", "revoked"] as const)(
  "does not open stale expert option: %s",
  async (failure) => {
    const request = vi.fn();
    if (failure === "removed")
      request.mockResolvedValueOnce({
        ...result,
        status: "NO_MATCH",
        items: [],
      });
    else
      request
        .mockResolvedValueOnce(result)
        .mockResolvedValueOnce(
          failure === "unverified"
            ? { ...catalog, isVerified: false }
            : failure === "location"
              ? { ...catalog, staff: [{ ...catalog.staff[0], locations: [] }] }
              : catalog,
        )
        .mockRejectedValueOnce(new Error("revoked"));
    const choose = vi.fn(),
      denied = vi.fn();
    await withExpertOption(
      { request } as never,
      session,
      item,
      () => true,
      denied,
      choose,
    );
    expect(choose).not.toHaveBeenCalled();
    expect(denied).toHaveBeenCalled();
  },
);
