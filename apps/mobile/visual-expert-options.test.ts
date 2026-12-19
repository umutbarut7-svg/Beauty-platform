import { expect, it, vi } from "vitest";
import type {
  MvpCatalog,
  MvpVisualSession,
  VisualExpertOptions,
} from "@beauty-platform/types";
import {
  expertsPath,
  readExpertOptions,
  withExpertOption,
} from "./visual-expert-options";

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
    .mockResolvedValueOnce(session)
    .mockResolvedValueOnce(result);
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
    "/mvp/v1/visual/sessions/session/experts?area=SKIN",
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

it("binds a visually compared target to the customer's chosen cosmetic service, not the AI report query", () => {
  const target = {
    targetPhotoId: "target",
    attempts: 1,
    serviceTerm: "yüz bakımı",
  };
  const scoped = {
    ...result,
    serviceTerm: "yüz bakımı",
    items: [{ ...item, serviceName: "Yüz Bakımı" }],
    basis: "CUSTOMER_SELECTED_TARGET_SERVICE",
    targetPhotoId: "target",
    attempts: 1,
  };
  expect(expertsPath(session, target)).toContain(
    "/target/target/experts?area=SKIN&attempt=1&service=y%C3%BCz%20bak%C4%B1m%C4%B1",
  );
  expect(readExpertOptions(scoped, session, target).serviceTerm).toBe(
    "yüz bakımı",
  );
  expect(() => readExpertOptions(scoped, session)).toThrow();
  expect(() => readExpertOptions(result, session, target)).toThrow();
  expect(() =>
    readExpertOptions({ ...scoped, attempts: 2 }, session, target),
  ).toThrow();
  expect(() =>
    readExpertOptions({ ...scoped, targetPhotoId: "other" }, session, target),
  ).toThrow();
  expect(() =>
    expertsPath(session, { ...target, serviceTerm: "dudak dolgusu" }),
  ).toThrow();
});
it.each([true, false])(
  "checks the target comparison after getting current catalogue and self report; live=%s",
  async (live) => {
    const target = {
      targetPhotoId: "target",
      attempts: 1,
      serviceTerm: "cilt bakımı",
    };
    const scoped = {
      ...result,
      basis: "CUSTOMER_SELECTED_TARGET_SERVICE",
      targetPhotoId: "target",
      attempts: 1,
    };
    const request = vi
      .fn()
      .mockResolvedValueOnce(scoped)
      .mockResolvedValueOnce(catalog)
      .mockResolvedValueOnce(session);
    if (live) request.mockResolvedValueOnce(scoped);
    else request.mockRejectedValueOnce(new Error("comparison withdrawn"));
    const choose = vi.fn(async () => {}),
      denied = vi.fn();
    await withExpertOption(
      { request } as never,
      session,
      item,
      () => true,
      denied,
      choose,
      target,
    );
    expect(request.mock.calls[0]?.[0]).toBe(expertsPath(session, target));
    expect(request.mock.calls[3]?.[0]).toBe(expertsPath(session, target));
    expect(choose).toHaveBeenCalledTimes(live ? 1 : 0);
    expect(denied).toHaveBeenCalledTimes(live ? 0 : 1);
  },
);

it.each([
  ["HAIR", "sakal tasarımı"],
  ["SKIN", "kaş tasarımı"],
  ["SKIN", "kirpik lifting"],
] as const)(
  "keeps the customer-selected %s grooming goal separate from the self analysis",
  (area, term) => {
    const self = {
      ...session,
      area,
      output: { ...session.output!, searchQuery: term },
    };
    const target = { targetPhotoId: "target", attempts: 1, serviceTerm: term };
    const scoped = {
      ...result,
      area,
      serviceTerm: term,
      items: [{ ...item, serviceName: term }],
      basis: "CUSTOMER_SELECTED_TARGET_SERVICE",
      targetPhotoId: "target",
      attempts: 1,
    };
    expect(expertsPath(self, target)).toContain(
      "service=" + encodeURIComponent(term),
    );
    expect(readExpertOptions(scoped, self, target).items[0]?.serviceName).toBe(
      term,
    );
    const forged = { ...result, area, serviceTerm: term, items: scoped.items };
    expect(() => readExpertOptions(forged, self)).toThrow();
    expect(() => expertsPath({ ...self, area: "NAIL" }, target)).toThrow();
    expect(() =>
      expertsPath(self, { ...target, serviceTerm: "saç ekimi" }),
    ).toThrow();
  },
);

it.each(["assignment-removed", "renamed", "grant-revoked"] as const)(
  "blocks self-report booking when the exact expert changes after catalog and report read: %s",
  async (reason) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(result)
      .mockResolvedValueOnce(catalog)
      .mockResolvedValueOnce(session);
    if (reason === "grant-revoked")
      request.mockRejectedValueOnce(new Error("withdrawn"));
    else
      request.mockResolvedValueOnce(
        reason === "renamed"
          ? { ...result, items: [{ ...item, staffName: "Changed" }] }
          : { ...result, status: "NO_MATCH", items: [] },
      );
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
    expect(request).toHaveBeenCalledTimes(4);
    expect(choose).not.toHaveBeenCalled();
    expect(denied).toHaveBeenCalledOnce();
  },
);

it("does not read an expired report's expert directory", async () => {
  const request = vi.fn(),
    choose = vi.fn(),
    denied = vi.fn();
  await withExpertOption(
    { request } as never,
    { ...session, expiresAt: "2020-01-01T00:00:00Z" },
    item,
    () => true,
    denied,
    choose,
  );
  expect(request).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
  expect(denied).toHaveBeenCalledOnce();
});
