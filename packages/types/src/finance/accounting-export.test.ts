import { expect, it } from "vitest";
import { accountingCsv } from "./accounting-export.js";

const scope = {
  businessId: "tenant-a",
  from: "2026-12-10",
  through: "2026-12-10",
};
const receipt = {
  version: "ORZELL_ACCOUNTING_V1",
  basis: "INTERNAL_RECORDS_ONLY",
  ...scope,
  timezone: "Europe/Istanbul",
  ledger: [
    {
      id: "-entry",
      type: "ADJUSTMENT",
      currency: "TRY",
      createdAt: "2026-12-09T21:00:00.000Z",
      tenderMethod: null,
      cashShiftId: null,
      reversalOfId: null,
      amountMinor: "9007199254740993",
    },
  ],
  movements: [],
  closedShifts: [],
};

it("exports exact minor units and protects spreadsheet references", () => {
  const result = accountingCsv(receipt, scope);
  expect(result.rowCount).toBe(1);
  expect(result.csv).toContain('"\'-entry"');
  expect(result.csv).toContain('"9007199254740993"');
});

it("rejects foreign scope, duplicate rows and records outside the local day", () => {
  expect(() =>
    accountingCsv({ ...receipt, businessId: "tenant-b" }, scope),
  ).toThrow();
  expect(() =>
    accountingCsv(
      { ...receipt, ledger: [...receipt.ledger, ...receipt.ledger] },
      scope,
    ),
  ).toThrow();
  expect(() =>
    accountingCsv(
      {
        ...receipt,
        ledger: [
          { ...receipt.ledger[0], createdAt: "2026-12-10T21:00:00.000Z" },
        ],
      },
      scope,
    ),
  ).toThrow();
});
