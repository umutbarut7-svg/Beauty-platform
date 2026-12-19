import { it, expect } from "vitest";
import { passportProducts } from "./passport-products.js";
it("only projects unchanged public names for the published visit", () => {
  const product = { isActive: true, isPublic: true, name: "Gold" };
  const response = {
    kind: "APPOINTMENT_MATERIAL",
    appointmentId: "visit",
    productId: "p",
    productName: "Gold",
    quantityAfter: "170",
    unitCost: "8",
  };
  const row = { product, productId: "p", operation: { response } };
  expect(passportProducts("visit", [row, row])).toEqual(["Gold"]);
  expect(passportProducts("other", [row])).toEqual([]);
  expect(
    passportProducts("visit", [
      { ...row, product: { ...product, isPublic: false } },
      { ...row, product: { ...product, name: "New" } },
      { ...row, productId: "other" },
      { ...row, operation: { response: { ...response, kind: "SALE" } } },
    ]),
  ).toEqual([]);
});
