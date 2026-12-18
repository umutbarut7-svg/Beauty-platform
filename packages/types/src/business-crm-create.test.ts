import { describe, it, expect, vi } from "vitest";
import {
  prepareCustomerCreate,
  prepareNoteCreate,
  postCrmCreate,
} from "./business-customers.js";
const key = "12345678-1234-4123-8123-123456789abc";
describe("confirmed CRM creation", () => {
  it("supports name-only CRM creation and requires a valid operation ID", () => {
    const draft = {
      firstName: " Ada ",
      lastName: "Lovelace",
      phone: "",
      email: "ada@example.test",
    };
    expect(prepareCustomerCreate("a", key, draft)).toMatchObject({
      data: {
        firstName: "Ada",
        lastName: "Lovelace",
        email: "ada@example.test",
      },
    });
    expect(
      prepareCustomerCreate("a", key, { ...draft, lastName: "", email: "" }),
    ).toMatchObject({ data: { firstName: "Ada", lastName: "" } });
    expect(() =>
      prepareCustomerCreate("a", key, { ...draft, firstName: "" }),
    ).toThrow();
    expect(() => prepareCustomerCreate("a", "bad", draft)).toThrow();
    expect(() => prepareNoteCreate("a", "c", key, " ")).toThrow();
  });
  it("pins scope and request ID across explicit retry", async () => {
    const command = prepareNoteCreate("a", "c", key, " Note ");
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "a",
        requestId: key,
        operation: "NOTE",
        resultId: "n",
      })
      .mockResolvedValueOnce({
        businessId: "b",
        requestId: key,
        operation: "NOTE",
        resultId: "n",
      });
    await expect(postCrmCreate({ request }, "a", command)).resolves.toEqual({
      id: "n",
    });
    await expect(postCrmCreate({ request }, "a", command)).rejects.toThrow(
      "receipt",
    );
    await expect(postCrmCreate({ request }, "b", command)).rejects.toThrow(
      "scope",
    );
    expect(request.mock.calls[0]).toEqual(request.mock.calls[1]);
  });
});
