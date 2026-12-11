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

it("exports the expense effective day and signs a compensating entry", () => {
  const expenses = [
    {
      id: "reversal-1",
      category: "SUPPLIES",
      currency: "TRY",
      amountMinor: "12345",
      day: scope.from,
      createdAt: "2026-12-11T10:00:00.000Z",
      reversalOfId: "expense-1",
      memo: "Private expense text",
    },
  ];
  const { csv, rowCount } = accountingCsv({ ...receipt, expenses }, scope);
  expect(rowCount).toBe(2);
  expect(csv).toContain('"EXPENSE","reversal-1"');
  expect(csv).toContain('"-12345"');
  expect(csv).not.toContain(expenses[0]!.memo);
  expect(() =>
    accountingCsv(
      { ...receipt, expenses: [{ ...expenses[0], day: "2026-12-11" }] },
      scope,
    ),
  ).toThrow();
});

it("links personnel cash settlement to its drawer entry without exporting references", () => {
  const createdAt = "2026-12-10T08:00:00.000Z";
  const drawer = {
    id: "drawer-a",
    shiftId: "shift-a",
    createdAt,
    currency: "TRY",
    direction: "OUT",
    amountMinor: "250",
  };
  const payment = {
    id: "earning-a",
    createdAt,
    currency: "TRY",
    method: "CASH",
    amountMinor: "250",
    drawerId: drawer.id,
    reference: "Bank reference private",
  };
  const data = { ...receipt, movements: [drawer], staffPayments: [payment] };
  const result = accountingCsv(data, scope);
  const columns = result.csv
    .split("\r\n")
    .find((row) => row.startsWith('"STAFF_PAYMENT"'))
    ?.split(",");
  expect(columns?.[14]).toBe('"drawer-a"');
  expect(result.rowCount).toBe(3);
  expect(result.csv).not.toContain(payment.reference);
  expect(() =>
    accountingCsv(
      { ...data, staffPayments: [{ ...payment, amountMinor: "251" }] },
      scope,
    ),
  ).toThrow();
});
