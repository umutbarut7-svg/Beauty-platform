import { expect, it, vi } from "vitest";
import { reportServiceTerm } from "./care-catalog";
import { withCurrentPlan } from "./report-action";
import type { MvpVisualSession } from "@beauty-platform/types";

it.each([
  ["hair", "SAÇ BAKIMI", "saç bakımı"],
  ["skin", " CİLT BAKIMI ", "cilt bakımı"],
  ["nail", "MANİKÜR", "manikür"],
] as const)(
  "offers an editable public service name for %s",
  (area, query, expected) => {
    expect(reportServiceTerm(area, query)).toBe(expected);
  },
);
it("keeps mixed areas, personal details, negation and clinical text out of discovery", () => {
  expect(reportServiceTerm("nail", "cilt bakımı")).toBeUndefined();
  expect(reportServiceTerm("hair", "manikür")).toBeUndefined();
  for (const term of [
    "yüz bakımı istemiyorum",
    "tedavi",
    "cilt bakımı: örnek",
    "cilt bakımı\u200b",
    "cilt bakımı?",
    "cilt bakımı\nexample@example.test",
    "",
  ]) {
    expect(reportServiceTerm("skin", term)).toBeUndefined();
  }
});

it("rechecks only the current report before calendar or discovery, ignoring late responses", async () => {
  const plan: MvpVisualSession = {
    area: "NAIL",
    id: "report",
    expiresAt: new Date(Date.now() + 3600000).toISOString(),
    provider: "OPENAI",
    model: "fixture",
    status: "PLAN",
    attempts: 1,
    output: {
      status: "PLAN",
      questions: [],
      limitations: [],
      observations: [],
      steps: ["A"],
      searchQuery: "manikür",
    },
  };
  const request = vi
    .fn()
    .mockResolvedValueOnce(plan)
    .mockRejectedValueOnce(new Error("withdrawn"))
    .mockResolvedValueOnce({
      ...plan,
      output: { ...plan.output, steps: ["B"] },
    })
    .mockResolvedValueOnce(plan);
  const use = vi.fn(),
    deny = vi.fn();
  let active = true;
  const apply = () =>
    withCurrentPlan({ request }, plan, "NAIL", () => active, deny, use);
  await apply();
  expect(request.mock.calls[0]).toEqual([
    "/mvp/v1/visual/sessions/report?area=NAIL",
  ]);
  expect(use).toHaveBeenCalledTimes(1);
  await apply();
  await apply();
  expect(deny).toHaveBeenCalledTimes(2);
  const delayed = apply();
  active = false;
  await delayed;
  await apply();
  expect(use).toHaveBeenCalledTimes(1);
  expect(deny).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenCalledTimes(4);
});
