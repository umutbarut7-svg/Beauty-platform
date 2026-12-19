import { expect, it, vi } from "vitest";
import {
  comparisonPair,
  readVisualProgressFrames,
} from "./visual-progress-comparison.js";
import type { MvpApiClient } from "./mvp-client.js";
import type { MvpVisualSession } from "./mvp-visual.js";
const now = Date.parse("2026-12-19T10:00:00Z");
const expiresAt = "2026-12-19T11:00:00Z";
const pair = {
  area: "SKIN",
  items: [
    { sessionId: "earlier", attempts: 1, storedAt: "2026-12-18T10:00:00Z" },
    { sessionId: "later", attempts: 2, storedAt: "2026-12-19T09:00:00Z" },
  ],
};
const session = (id: string, attempts: number): MvpVisualSession => ({
  area: "SKIN",
  id,
  attempts,
  status: "PLAN",
  provider: "OPENAI",
  model: "fixture",
  expiresAt,
  output: {
    status: "PLAN",
    observations: [],
    questions: [],
    steps: ["Bakım"],
    searchQuery: "cilt bakımı",
    limitations: [],
  },
});
const preview = (sessionId: string, attempts: number) => ({
  area: "SKIN",
  sessionId,
  attempts,
  expiresAt,
  jpeg: "/9j/AAAA",
});
function api(overrides: Record<string, unknown> = {}) {
  const responses: Record<string, unknown> = {
    "/mvp/v1/visual/comparison?area=SKIN": pair,
    "/mvp/v1/visual/sessions/earlier?area=SKIN": session("earlier", 1),
    "/mvp/v1/visual/sessions/later?area=SKIN": session("later", 2),
    "/mvp/v1/visual/sessions/earlier/preview?area=SKIN": preview("earlier", 1),
    "/mvp/v1/visual/sessions/later/preview?area=SKIN": preview("later", 2),
    ...overrides,
  };
  const request = vi.fn(async (path: string) => {
    if (!(path in responses)) throw new Error("Unexpected request: " + path);
    return responses[path];
  });
  return {
    request,
    client: { request: request as unknown as MvpApiClient["request"] },
  };
}
it("accepts only two chronological same-area records and projects away extra fields", () => {
  const raw = {
    ...pair,
    items: [
      { ...pair.items[0], privateReferenceId: "not-for-display" },
      pair.items[1],
    ],
  };
  expect(comparisonPair(raw, "SKIN", now)).toEqual(pair.items);
  for (const invalid of [
    null,
    { ...pair, items: [null, pair.items[1]] },
    { ...pair, items: [{ ...pair.items[0], attempts: 4 }, pair.items[1]] },
    {
      ...pair,
      items: [
        { ...pair.items[0], storedAt: "2026-11-31T10:00:00Z" },
        pair.items[1],
      ],
    },
  ])
    expect(comparisonPair(invalid, "SKIN", now)).toBeNull();
});
it("uses only the five scoped reads and exposes both verified previews or neither", async () => {
  const { request, client } = api();
  const frames = await readVisualProgressFrames(
    client,
    "SKIN",
    () => true,
    () => now,
  );
  expect(frames).toHaveLength(2);
  expect(request.mock.calls).toEqual([
    ["/mvp/v1/visual/comparison?area=SKIN"],
    ["/mvp/v1/visual/sessions/earlier?area=SKIN"],
    ["/mvp/v1/visual/sessions/later?area=SKIN"],
    ["/mvp/v1/visual/sessions/earlier/preview?area=SKIN"],
    ["/mvp/v1/visual/sessions/later/preview?area=SKIN"],
  ]);
  const bad = api({
    "/mvp/v1/visual/sessions/later/preview?area=SKIN": {
      ...preview("later", 2),
      expiresAt: "2026-12-19T12:00:00Z",
    },
  });
  await expect(
    readVisualProgressFrames(
      bad.client,
      "SKIN",
      () => true,
      () => now,
    ),
  ).rejects.toThrow("PAIR_UNAVAILABLE");
});
it("does not read previews if either report is invalid or the view is closed between phases", async () => {
  const bad = api({
    "/mvp/v1/visual/sessions/later?area=SKIN": {
      ...session("later", 2),
      area: "HAIR",
    },
  });
  await expect(
    readVisualProgressFrames(
      bad.client,
      "SKIN",
      () => true,
      () => now,
    ),
  ).rejects.toThrow("PAIR_UNAVAILABLE");
  expect(bad.request).toHaveBeenCalledTimes(3);
  const hidden = api();
  await expect(
    readVisualProgressFrames(
      hidden.client,
      "SKIN",
      () => hidden.request.mock.calls.length < 3,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(hidden.request).toHaveBeenCalledTimes(3);
  const hiddenAfterPreview = api();
  await expect(
    readVisualProgressFrames(
      hiddenAfterPreview.client,
      "SKIN",
      () => hiddenAfterPreview.request.mock.calls.length < 5,
      () => now,
    ),
  ).resolves.toBeNull();
  expect(hiddenAfterPreview.request).toHaveBeenCalledTimes(5);
});
