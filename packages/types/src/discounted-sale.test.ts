import { expect, it } from "vitest";
import {
  discountedUnit,
  ticketDiscount,
  parseDiscount,
} from "./finance/sales-ticket.js";
import { parseSalesCommand } from "./finance/sales-recovery.js";
it("rounds each discount once in kuruş so a returned unit has the original net price", () => {
  expect(discountedUnit("1255", 10)).toBe("1129");
  expect(discountedUnit("999999999999999999", 50)).toBe("499999999999999999");
  expect(ticketDiscount(" ")).toEqual({});
  for (const value of ["0", "100", "1.5", "-1"])
    expect(() => ticketDiscount(value)).toThrow();
  expect(() => parseDiscount({ discountPercent: 10 })).toThrow();
});
it("preserves service discounts on recovery and rejects changed command shapes", () => {
  const command = {
    kind: "ticket",
    appointmentId: "appointment1",
    businessCustomerId: null,
    products: [],
    discountPercent: 15,
  };
  expect(parseSalesCommand(command)).toEqual(command);
  expect(() =>
    parseSalesCommand({ ...command, discountPercent: 101 }),
  ).toThrow();
});
