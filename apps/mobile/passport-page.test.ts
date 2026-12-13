import { describe, expect, it } from "vitest";
import { appendPassportPage, parsePassportPage } from "./passport-page";
const row = {
  id: "record",
  businessId: "business",
  appointmentId: "booking",
  summary: "Bakım",
  createdAt: "2026-12-09T12:00:00Z",
  satisfaction: null,
};
describe("passport pagination", () => {
  it("returns only approved fields and permits a completed empty history", () => {
    expect(
      parsePassportPage({
        items: [{ ...row, ownerId: "private" }],
        nextCursor: null,
      }),
    ).toEqual({ items: [row], nextCursor: null });
    expect(parsePassportPage({ items: [], nextCursor: null })).toEqual({
      items: [],
      nextCursor: null,
    });
  });
  it("rejects duplicate, unsafe and inconsistent cursors", () => {
    expect(() =>
      parsePassportPage({ items: [row, row], nextCursor: null }),
    ).toThrow();
    expect(() =>
      parsePassportPage({ items: [row], nextCursor: "../other" }),
    ).toThrow();
    expect(() =>
      parsePassportPage({ items: [row], nextCursor: row.id }),
    ).toThrow();
  });
  it("deduplicates across pages and refuses a repeated requested cursor", () => {
    const next = { ...row, id: "next" };
    expect(
      appendPassportPage([row], { items: [next], nextCursor: null }, row.id),
    ).toEqual({ items: [row, next], nextCursor: null });
    expect(
      appendPassportPage(
        [row],
        { items: [row, next], nextCursor: null },
        "other",
      ).items,
    ).toEqual([row, next]);
    expect(() =>
      appendPassportPage([row], { items: [row], nextCursor: null }, row.id),
    ).toThrow();
  });
});
