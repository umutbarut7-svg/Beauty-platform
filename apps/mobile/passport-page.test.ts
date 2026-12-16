import { describe, expect, it } from "vitest";
import {
  appendPassportPage,
  parsePassportPage,
  passportServiceName,
  passportVisitDate,
  passportUsedProducts,
} from "./passport-page";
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
  it("preserves service context and strips unapproved nested fields", () => {
    const appointment = {
      startsAt: row.createdAt,
      completedAt: null,
      service: { name: "Saç bakımı" },
      business: { name: "Salon" },
    };
    const result = parsePassportPage({
      items: [
        { ...row, appointment: { ...appointment, customerId: "private" } },
      ],
      nextCursor: null,
    });
    expect(result.items).toEqual([{ ...row, appointment }]);
    expect(() =>
      parsePassportPage({
        items: [
          { ...row, appointment: { ...appointment, startsAt: "invalid" } },
        ],
        nextCursor: null,
      }),
    ).toThrow("Invalid passport appointment");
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

describe("passport assistant history", () => {
  it("matches an appointment summary only within the selected business and recorded instant", () => {
    const appointment = {
      startsAt: row.createdAt,
      completedAt: null,
      service: { name: "Saç bakımı" },
      business: { name: "Salon" },
    };
    const entries = [{ ...row, appointment }];
    expect(
      passportServiceName(
        entries,
        row.businessId,
        row.appointmentId,
        "2026-12-09T15:00:00+03:00",
      ),
    ).toBe("Saç bakımı");
    expect(
      passportServiceName(
        entries,
        "other-business",
        row.appointmentId,
        appointment.startsAt,
      ),
    ).toBeNull();
    expect(
      passportServiceName(
        entries,
        row.businessId,
        "other-appointment",
        appointment.startsAt,
      ),
    ).toBeNull();
    expect(
      passportServiceName(
        entries,
        row.businessId,
        row.appointmentId,
        "2026-12-09T14:00:00Z",
      ),
    ).toBeNull();
  });
});

it("shows the booked day in the appointment timezone rather than the result publication day", () => {
  expect(
    passportVisitDate({
      ...row,
      appointment: {
        startsAt: "2026-12-02T22:00:00Z",
        completedAt: null,
        timezone: "Europe/Istanbul",
        service: { name: "Kesim" },
        business: { name: "Salon" },
      },
    }),
  ).toMatchObject({ day: "3", month: "Ara", year: "2026" });
});

it("summarizes only recorded product names without inventing sensitivity information", () => {
  const appointment = {
    startsAt: row.createdAt,
    completedAt: null,
    service: { name: "Saç bakımı" },
    business: { name: "Salon" },
  };
  const result = parsePassportPage({
    items: [
      {
        ...row,
        appointment: { ...appointment, products: ["Mor Şampuan", " Maske "] },
      },
      {
        ...row,
        id: "next",
        appointment: { ...appointment, products: ["mor şampuan", "Keratin"] },
      },
      { ...row, id: "third" },
    ],
    nextCursor: null,
  });
  expect(passportUsedProducts(result.items)).toEqual([
    "Mor Şampuan",
    "Maske",
    "Keratin",
  ]);
  expect(passportUsedProducts([])).toEqual([]);
});
