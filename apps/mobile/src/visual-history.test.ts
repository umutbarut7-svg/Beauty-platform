import { it, expect } from "vitest";
import { activeConsultations, activePhotoConsents } from "../visual-history";
const now = Date.parse("2026-12-10T10:00:00Z");
const row = {
  id: "test",
  area: "NAIL",
  status: "CREATED",
  intent: "Bakım",
  target: "Rutin",
  consentId: "consent",
  createdAt: "2026-12-09T10:00:00Z",
  expiresAt: "2026-12-11T10:00:00Z",
};
it("does not retain unrelated photo, reference or provider output fields from consultation summaries", () => {
  const privateExtra = {
    ...row,
    photoUrl: "private",
    referencePhoto: "private",
    providerOutput: { raw: "private" },
  };
  expect(activeConsultations({ items: [privateExtra] }, "NAIL", now)).toEqual([
    row,
  ]);
});
it("limits history to live grants in the requested area", () => {
  expect(activeConsultations({ items: [row] }, "NAIL", now)).toEqual([row]);
  expect(activePhotoConsents([row], "NAIL", now)).toEqual([
    { id: row.id, expiresAt: row.expiresAt },
  ]);
  expect(
    activeConsultations({ items: [row] }, "NAIL", Date.parse(row.expiresAt)),
  ).toEqual([]);
  expect(() => activePhotoConsents([row], "HAIR", now)).toThrow();
  expect(() => activePhotoConsents([row, row], "NAIL", now)).toThrow();
});
it.each([
  { id: "../x" },
  { area: "SKIN" },
  { consentId: "a/b" },
  { expiresAt: "bad" },
  { intent: null },
  { status: "UNKNOWN" },
])(
  "refuses invalid history before displaying private text or creating action URLs",
  (patch) => {
    expect(() =>
      activeConsultations({ items: [{ ...row, ...patch }] }, "NAIL", now),
    ).toThrow();
  },
);
