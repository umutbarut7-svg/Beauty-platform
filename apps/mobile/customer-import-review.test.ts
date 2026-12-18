import { it, expect, vi } from "vitest";
import { salonImport } from "@beauty-platform/types";
import { customerImportReview } from "./customer-import-review";
const input =
  "Ada · A\tÖrnek\t05320000012\tprivate@example.test\nEce\tTest\t\tother@example.test";
it("shows the row and availability of contact methods without exposing the customer", async () => {
  const request = vi.fn().mockResolvedValue({
    businessId: "shop",
    digest: "a".repeat(64),
    add: [true, false],
  });
  const plan = await salonImport.preview(
    { request },
    "shop",
    "Müşteriler",
    input,
  );
  expect(customerImportReview(input, plan.labels)).toEqual([
    "1. satır · Yeni · Telefon ••12 · E-posta var",
    "2. satır · Mevcut · E-posta var",
  ]);
  expect(plan.input).toBe(input);
  expect(request).toHaveBeenCalledTimes(1);
  expect(() =>
    customerImportReview(input, [...plan.labels].reverse()),
  ).toThrow();
  expect(() => customerImportReview(input, [])).toThrow();
});

it("explicitly identifies contactless CRM rows without displaying names", () => {
  const input = "Synthetic\tCustomer\t\t\tSADECE_CRM";
  expect(
    customerImportReview(input, ["+ Synthetic Customer · Yalnız işletme CRM"]),
  ).toEqual(["1. satır · Yeni · İletişim yok · Yalnız işletme CRM"]);
});
