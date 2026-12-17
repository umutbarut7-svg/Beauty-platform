import { it, expect, vi } from "vitest";
import type { MvpVisualSession } from "@beauty-platform/types";
import { withMatchedService } from "./report-action";
const session: MvpVisualSession = {
  id: "report",
  area: "HAIR",
  attempts: 1,
  model: "test",
  provider: "OPENAI",
  status: "PLAN",
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
  output: {
    status: "PLAN",
    steps: ["step"],
    questions: [],
    observations: [],
    limitations: [],
    searchQuery: "saç bakımı",
  },
};
const match = {
  businessId: "shop",
  serviceId: "care",
  businessName: "Sample",
  serviceName: "Care",
  similarity: 0.5,
};
const saved = {
  status: "READY",
  result: { provider: "OPENAI_PGVECTOR", status: "MATCHED", items: [match] },
};
const catalog = {
  id: "shop",
  name: "Sample",
  services: [{ id: "care", name: "Care" }],
  locations: [{ id: "here" }],
  staff: [
    {
      id: "one",
      services: [{ serviceId: "care" }],
      locations: [{ locationId: "here" }],
    },
  ],
};
function setup() {
  const unavailable = vi.fn();
  const request = vi.fn(),
    choose = vi.fn(async () => {}),
    deny = vi.fn();
  let visible = true;
  return {
    request,
    unavailable,
    choose,
    deny,
    hide: () => {
      visible = false;
    },
    open: (s = session) =>
      withMatchedService(
        { request },
        s,
        match,
        () => visible,
        deny,
        choose,
        unavailable,
      ),
  };
}
it("opens only the verified service after three reads with no analysis or booking write", async () => {
  const h = setup();
  h.request
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce(catalog)
    .mockResolvedValueOnce(session);
  await h.open();
  expect(h.request.mock.calls).toEqual([
    ["/mvp/v1/visual/sessions/report/matches"],
    ["/mvp/v1/catalog/shop"],
    ["/mvp/v1/visual/sessions/report"],
  ]);
  expect(h.choose).toHaveBeenCalledWith(catalog, "care");
});
it("does not follow an obsolete match, withdrawn consent or a different area", async () => {
  const h = setup();
  await h.open({ ...session, area: "NAIL" });
  expect(h.request).not.toHaveBeenCalled();
  h.request
    .mockResolvedValueOnce({
      ...saved,
      result: { ...saved.result, items: [{ ...match, businessId: "other" }] },
    })
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce(catalog)
    .mockRejectedValueOnce(new Error("withdrawn"));
  await h.open();
  await h.open();
  expect(h.deny).toHaveBeenCalledTimes(3);
  expect(h.choose).not.toHaveBeenCalled();
});
it("stops if staff availability or report visibility changes during the catalogue read", async () => {
  const h = setup();
  h.request
    .mockResolvedValueOnce(saved)
    .mockResolvedValueOnce({ ...catalog, staff: [] })
    .mockResolvedValueOnce(saved)
    .mockImplementationOnce(async () => {
      h.hide();
      return catalog;
    });
  await h.open();
  expect(h.unavailable).toHaveBeenCalledTimes(1);
  await h.open();
  expect(h.choose).not.toHaveBeenCalled();
  expect(h.request).toHaveBeenCalledTimes(4);
});
