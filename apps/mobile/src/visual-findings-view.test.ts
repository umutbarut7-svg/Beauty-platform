import { expect, it } from "vitest";
import {
  VISUAL_FINDING_SCHEMA,
  visualFindingFields,
  type MvpVisualSession,
} from "@beauty-platform/types";
import { visibleVisualReport } from "../visual-report-view";
const now = Date.parse("2026-12-18T20:00:00Z");
const session: MvpVisualSession = {
  id: "report",
  area: "SKIN",
  status: "PLAN",
  attempts: 1,
  expiresAt: "2027-01-01T00:00:00Z",
  provider: "OPENAI",
  model: "fixture",
  output: {
    status: "PLAN",
    observations: ["Fotoğrafta parlak görünüm."],
    questions: [],
    steps: ["Bakım danışmanlığı"],
    searchQuery: "cilt bakımı",
    limitations: ["Nem oranı ölçülmedi."],
  },
};
it("keeps old reports readable without inventing findings", () => {
  expect(visibleVisualReport(session, now, "SKIN")).toEqual(session.output);
  expect(visibleVisualReport(session, now, "SKIN")?.findings).toBeUndefined();
});
it("only displays complete area-bound findings and rejects unverified numeric claims", () => {
  const findings = {
    schema: VISUAL_FINDING_SCHEMA,
    area: "SKIN" as const,
    values: {
      ...Object.fromEntries(
        Object.keys(visualFindingFields("SKIN")).map((key) => [key, "UNKNOWN"]),
      ),
      shine: "SHINY",
    },
  };
  expect(
    visibleVisualReport(
      { ...session, output: { ...session.output!, findings } },
      now,
      "SKIN",
    )?.findings,
  ).toEqual(findings);
  expect(
    visibleVisualReport(
      {
        ...session,
        output: { ...session.output!, findings: { ...findings, area: "HAIR" } },
      },
      now,
      "SKIN",
    ),
  ).toBeNull();
  expect(
    visibleVisualReport(
      {
        ...session,
        output: { ...session.output!, observations: ["Nem oranı %75"] },
      },
      now,
      "SKIN",
    ),
  ).toBeNull();
});
