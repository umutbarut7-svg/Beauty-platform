import { expect, it } from "vitest";
import { visibleVisualReport } from "./visual-report-read.js";
import { activeConsultations } from "./visual-history-read.js";
import {
  VISUAL_FINDING_SCHEMA,
  visualFindingFields,
} from "./visual-findings.js";
import type { MvpVisualSession } from "./mvp-visual.js";
const now = Date.parse("2030-01-01T10:00:00Z");
const report: MvpVisualSession = {
  id: "report",
  area: "SKIN",
  status: "PLAN",
  attempts: 1,
  expiresAt: "2030-01-01T11:00:00Z",
  provider: "OPENAI",
  model: "synthetic",
  output: {
    status: "PLAN",
    observations: ["Kozmetik görünüm"],
    questions: [],
    steps: ["Bakımı görüş"],
    searchQuery: "cilt bakımı",
    limitations: ["Tıbbi tanı değildir"],
    findings: {
      schema: VISUAL_FINDING_SCHEMA,
      area: "SKIN",
      values: Object.fromEntries(
        Object.entries(visualFindingFields("SKIN")).map(([key, field]) => [
          key,
          Object.keys(field.values)[0],
        ]),
      ),
    },
  },
};

it("shares the same area-, provider-, version- and expiry-bound display contract for web and mobile", () => {
  expect(visibleVisualReport(report, now, "SKIN")).toEqual(report.output);
  expect(visibleVisualReport(report, now, "HAIR")).toBeNull();
  expect(
    visibleVisualReport({ ...report, provider: "UNVERIFIED" }, now, "SKIN"),
  ).toBeNull();
  expect(
    visibleVisualReport(
      { ...report, expiresAt: "2029-12-31T11:00:00Z" },
      now,
      "SKIN",
    ),
  ).toBeNull();
  expect(
    visibleVisualReport(
      { ...report, output: { ...report.output!, observations: ["92/100"] } },
      now,
      "SKIN",
    ),
  ).toBeNull();
});

it("projects only the approved report and active owner list fields, never private reference data", () => {
  const output = { ...report.output!, referenceImage: "private" };
  expect(
    visibleVisualReport({ ...report, output }, now, "SKIN"),
  ).not.toHaveProperty("referenceImage");
  const row = {
    id: "report",
    area: "SKIN",
    status: "PLAN",
    expiresAt: report.expiresAt,
    createdAt: "2030-01-01T09:00:00Z",
    intent: "Cilt bakımı",
    target: "Kozmetik görünüm",
    consentId: "consent",
    privateObjectKey: "private",
  };
  expect(
    activeConsultations({ items: [row] }, "SKIN", now)[0],
  ).not.toHaveProperty("privateObjectKey");
  expect(() => activeConsultations({ items: [row] }, "HAIR", now)).toThrow();
  expect(
    activeConsultations({ items: [row] }, "SKIN", Date.parse(report.expiresAt)),
  ).toEqual([]);
});
