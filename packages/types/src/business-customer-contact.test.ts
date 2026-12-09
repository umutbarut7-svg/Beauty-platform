import { describe, it, expect, vi } from "vitest";
import {
  prepareContactEdit,
  reviseCustomerContact,
} from "./business-customers.js";
const customer = {
  id: "c",
  businessId: "a",
  firstName: "Ada",
  lastName: "A",
  updatedAt: "2026-12-09T10:00:00.000Z",
};
const draft = {
  phone: "+90 555 111 22 33",
  email: " ADA@EXAMPLE.TEST ",
  alternateEmail: "",
};
describe("customer contact revision", () => {
  it("normalizes contact values and supports explicit clearing", () => {
    expect(prepareContactEdit(draft)).toEqual({
      phone: "+905551112233",
      email: "ada@example.test",
      alternateEmail: null,
    });
    expect(() => prepareContactEdit({ ...draft, phone: "1-----" })).toThrow();
    expect(() => prepareContactEdit({ ...draft, email: "bad" })).toThrow();
  });
  it("rejects foreign and stale receipts and sends only allowed fields", async () => {
    const data = prepareContactEdit(draft);
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ...data,
        id: "c",
        businessId: "a",
        updatedAt: "2026-12-09T10:00:00.001Z",
      })
      .mockResolvedValueOnce({
        ...data,
        id: "c",
        businessId: "a",
        updatedAt: customer.updatedAt,
      });
    await expect(
      reviseCustomerContact({ request }, "b", customer, draft),
    ).rejects.toThrow();
    await expect(
      reviseCustomerContact({ request }, "a", customer, draft),
    ).resolves.toEqual({ id: "c" });
    expect(request).toHaveBeenCalledWith(
      "/businesses/a/customers/c/contact/revision",
      "PATCH",
      { ...data, expectedUpdatedAt: customer.updatedAt },
    );
    await expect(
      reviseCustomerContact({ request }, "a", customer, draft),
    ).rejects.toThrow("receipt");
  });
});
