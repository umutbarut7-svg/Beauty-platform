import { expect, it, vi } from "vitest";
import {
  expertsPath,
  readVisualExperts,
  prepareVisualExpertBooking,
} from "./visual-expert-read.js";
import type { MvpApiClient } from "./mvp-client.js";
import type {
  MvpVisualSession,
  VisualExpertOptions,
  DesiredLookExpertScope,
} from "./mvp-visual.js";
const now = Date.parse("2026-12-19T10:00:00Z");
const session: MvpVisualSession = {
  id: "report",
  area: "HAIR",
  status: "PLAN",
  attempts: 2,
  provider: "OPENAI",
  model: "fixture",
  expiresAt: "2026-12-19T11:00:00Z",
  output: {
    status: "PLAN",
    observations: [],
    questions: [],
    steps: ["Bakımı görüş"],
    searchQuery: "saç bakımı",
    limitations: [],
  },
};
const option: VisualExpertOptions["items"][number] = {
  businessId: "shop",
  businessName: "Salon",
  serviceId: "service",
  serviceName: "saç bakımı",
  staffId: "expert",
  staffName: "Uzman",
  completedAppointments: 3,
  approvedPortfolioCount: 1,
  rating: { average: 4, count: 2 },
  cities: ["İstanbul"],
};
const options = {
  area: "HAIR",
  sessionId: "report",
  serviceTerm: "saç bakımı",
  status: "OPTIONS",
  truncated: false,
  items: [option],
};
const target: DesiredLookExpertScope = {
  targetPhotoId: "target",
  attempts: 2,
  serviceTerm: "saç bakımı",
};
const targetOptions = {
  ...options,
  basis: "CUSTOMER_SELECTED_TARGET_SERVICE",
  targetPhotoId: "target",
  attempts: 2,
};
const sharedPath =
  "/discovery/shared-service?businessId=shop&serviceId=service&professionalId=expert";
const reportPath = "/mvp/v1/visual/sessions/report?area=HAIR";
const service = {
  business: { id: "shop", name: "Salon", timezone: "Europe/Istanbul" },
  locations: [{ id: "location", name: "Merkez" }],
  service: {
    id: "service",
    name: "saç bakımı",
    price: "100",
    currency: "TRY",
    durationMinutes: 30,
  },
  professionals: [
    { id: "expert", displayName: "Uzman", price: "100", durationMinutes: 30 },
  ],
};
function fixture(
  override: Record<string, unknown> = {},
  changedFinal?: unknown,
) {
  const paths: Record<string, unknown> = {
    [expertsPath(session)]: options,
    [expertsPath(session, target)]: targetOptions,
    [sharedPath]: service,
    [reportPath]: session,
    ...override,
  };
  const reads = new Map<string, number>();
  const request = vi.fn(async (path: string) => {
    const n = (reads.get(path) ?? 0) + 1;
    reads.set(path, n);
    if (!(path in paths)) throw new Error("Unexpected request");
    if (n > 1 && path.includes("/experts?") && changedFinal !== undefined)
      return changedFinal;
    return paths[path];
  });
  return {
    client: { request: request as unknown as MvpApiClient["request"] },
    request,
  };
}
it("reads only closed cosmetic directory options and rejects medical or mismatched target scope", async () => {
  const f = fixture();
  const value = await readVisualExperts(
    f.client,
    session,
    () => true,
    target,
    () => now,
  );
  expect(value?.items).toEqual([option]);
  expect(f.request.mock.calls).toEqual([[expertsPath(session, target)]]);
  await expect(
    readVisualExperts(
      f.client,
      session,
      () => true,
      { ...target, serviceTerm: "saç ekimi" },
      () => now,
    ),
  ).rejects.toThrow();
  expect(f.request).toHaveBeenCalledTimes(1);
  const wrong = fixture({
    [expertsPath(session, target)]: {
      ...targetOptions,
      targetPhotoId: "other",
    },
  });
  await expect(
    readVisualExperts(
      wrong.client,
      session,
      () => true,
      target,
      () => now,
    ),
  ).rejects.toThrow();
});
it("checks exact public booking availability and re-verifies report and target directory before handing off", async () => {
  const f = fixture();
  const offer = await prepareVisualExpertBooking(
    f.client,
    session,
    option,
    "true",
    () => true,
    target,
    () => now,
  );
  expect(offer).toEqual({
    target: {
      businessId: "shop",
      serviceId: "service",
      professionalId: "expert",
    },
    service,
  });
  expect(f.request.mock.calls).toEqual([
    [expertsPath(session, target)],
    [sharedPath],
    [reportPath],
    [expertsPath(session, target)],
  ]);
});
it("does not open booking on disabled publication, changed assignment, revoked source, or closed private view", async () => {
  const closed = fixture();
  await expect(
    prepareVisualExpertBooking(
      closed.client,
      session,
      option,
      "false",
      () => true,
      target,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(closed.request).not.toHaveBeenCalled();
  const mismatch = fixture({
    [sharedPath]: {
      ...service,
      professionals: [
        { ...service.professionals[0], displayName: "Başka uzman" },
      ],
    },
  });
  await expect(
    prepareVisualExpertBooking(
      mismatch.client,
      session,
      option,
      "true",
      () => true,
      target,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(mismatch.request).toHaveBeenCalledTimes(2);
  const revoked = fixture({
    [reportPath]: { ...session, status: "REVOKED", output: null },
  });
  await expect(
    prepareVisualExpertBooking(
      revoked.client,
      session,
      option,
      "true",
      () => true,
      target,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(revoked.request).toHaveBeenCalledTimes(3);
  const final = fixture(
    {},
    { ...targetOptions, status: "NO_MATCH", items: [] },
  );
  await expect(
    prepareVisualExpertBooking(
      final.client,
      session,
      option,
      "true",
      () => true,
      target,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(final.request).toHaveBeenCalledTimes(4);
  const hidden = fixture();
  await expect(
    prepareVisualExpertBooking(
      hidden.client,
      session,
      option,
      "true",
      () => hidden.request.mock.calls.length < 2,
      target,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(hidden.request).toHaveBeenCalledTimes(2);
});

it.each(["changed-plan", "changed-model", "changed-area"] as const)(
  "does not transfer an expert booking from a changed self report: %s",
  async (reason) => {
    const fresh =
      reason === "changed-plan"
        ? {
            ...session,
            output: { ...session.output!, steps: ["Changed step"] },
          }
        : reason === "changed-model"
          ? { ...session, model: "other-model" }
          : { ...session, area: "SKIN" };
    const f = fixture({ [reportPath]: fresh });
    await expect(
      prepareVisualExpertBooking(
        f.client,
        session,
        option,
        "true",
        () => true,
        undefined,
        () => now,
      ),
    ).resolves.toBeNull();
    expect(f.request.mock.calls).toEqual([
      [expertsPath(session)],
      [sharedPath],
      [reportPath],
    ]);
  },
);
