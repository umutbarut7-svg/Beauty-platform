import { it, expect } from "vitest";
import {
  additionalServices,
  preferredStaffForBooking,
} from "./booking-options";
const rows = ["cut", "care", "color", "foreign"].map((id) => ({
  id,
  currency: id === "foreign" ? "EUR" : "TRY",
}));
const staff = [
  { id: "A", services: rows.map((s) => ({ serviceId: s.id })) },
  { id: "C", services: [{ serviceId: "care" }, { serviceId: "color" }] },
];
it("keeps a portfolio selection and excludes incompatible lines", () => {
  expect(additionalServices(rows, [rows[1]!], staff, "C")).toEqual([rows[2]]);
  expect(additionalServices(rows, [rows[1]!], staff, "missing")).toEqual([]);
  expect(additionalServices(rows, [rows[1]!, rows[2]!], staff, "C")).toEqual(
    [],
  );
});
it("only offers common staff options without repeating basket items or mixing currencies", () => {
  expect(additionalServices(rows, [rows[0]!], staff.slice(0, 1), "")).toEqual(
    rows.slice(1, 3),
  );
  expect(additionalServices(rows, [rows[0]!], [], "")).toEqual([]);
  expect(additionalServices(rows, rows, staff, "")).toEqual([]);
});

it("keeps the preferred professional only at branches covering every line", () => {
  const catalog = {
    staff: staff.map((person) => ({
      ...person,
      locations: [{ locationId: "here" }],
    })),
  } as unknown as Parameters<typeof preferredStaffForBooking>[0];
  const select = (branch: string, extra: string) =>
    preferredStaffForBooking(catalog, "care", branch, "C", [extra]);
  expect(select("here", "color")).toBe("C");
  expect(select("here", "cut")).toBe("");
  expect(select("away", "color")).toBe("");
});
