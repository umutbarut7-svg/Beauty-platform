import { describe, it, expect, vi } from "vitest";
import { reviseCustomerName } from "./business-customers.js";
const customer = {
  id: "c",
  businessId: "a",
  firstName: "Ada",
  lastName: "Lovelace",
  updatedAt: "2026-12-09T10:00:00.000Z",
};
const edit = { firstName: "Ada", lastName: "Byron" };
describe("customer name revision", () => {
  it("does not dispatch foreign or revisionless edits", async () => {
    const request = vi.fn();
    await expect(
      reviseCustomerName({ request }, "b", customer, edit),
    ).rejects.toThrow();
    await expect(
      reviseCustomerName(
        { request },
        "a",
        { ...customer, updatedAt: undefined },
        edit,
      ),
    ).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
  it("requires exact scoped receipt and newer revision", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        ...customer,
        ...edit,
        updatedAt: "2026-12-09T10:00:00.001Z",
      })
      .mockResolvedValueOnce({ ...customer, ...edit });
    await expect(
      reviseCustomerName({ request }, "a", customer, edit),
    ).resolves.toEqual({ id: "c" });
    expect(request).toHaveBeenCalledWith(
      "/businesses/a/customers/c/name/revision",
      "PATCH",
      { ...edit, expectedUpdatedAt: customer.updatedAt },
    );
    await expect(
      reviseCustomerName({ request }, "a", customer, edit),
    ).rejects.toThrow("receipt");
  });
});
