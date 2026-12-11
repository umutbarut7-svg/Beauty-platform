import type { MvpApiClient } from "../mvp-client.js";
import { validDay } from "./daily-close.js";
import { currencyCode, minor, object, resourceId } from "./financial-cash.js";

const ledgerTypes = [
  "CHARGE",
  "COMMISSION",
  "PLATFORM_FEE",
  "REFUND",
  "CREDIT",
  "PAYOUT",
  "ADJUSTMENT",
  "REVERSAL",
] as const;
const tenders = ["CASH", "POS", "BANK_TRANSFER"] as const;
type Scope = { businessId: string; from: string; through: string };

function id(value: unknown) {
  if (!resourceId(value)) throw new Error("Invalid accounting reference");
  return value;
}
function timestamp(value: unknown) {
  if (
    typeof value !== "string" ||
    !Number.isFinite(Date.parse(value)) ||
    new Date(value).toISOString() !== value
  )
    throw new Error("Invalid accounting timestamp");
  return value;
}
function enumValue(value: unknown, choices: readonly string[]) {
  if (typeof value !== "string" || !choices.includes(value))
    throw new Error("Invalid accounting entry type");
  return value;
}
function numeric(value: unknown, signed = false) {
  return value === null ? "" : minor(value, signed);
}
function range(scope: Scope) {
  if (
    !resourceId(scope.businessId) ||
    !validDay(scope.from) ||
    !validDay(scope.through) ||
    scope.from > scope.through ||
    Date.parse(scope.through) - Date.parse(scope.from) >= 31 * 86400000
  )
    throw new Error("Geçerli, en fazla 31 günlük bir tarih aralığı seçin.");
}

export function accountingCsv(input: unknown, scope: Scope) {
  range(scope);
  const data = object(input);
  const expenses = data.expenses === undefined ? [] : data.expenses;
  const staffAccruals =
    data.staffAccruals === undefined ? [] : data.staffAccruals;
  const staffPayments =
    data.staffPayments === undefined ? [] : data.staffPayments;
  if (
    data.version !== "ORZELL_ACCOUNTING_V1" ||
    data.basis !== "INTERNAL_RECORDS_ONLY" ||
    data.businessId !== scope.businessId ||
    data.from !== scope.from ||
    data.through !== scope.through ||
    typeof data.timezone !== "string" ||
    !Array.isArray(data.ledger) ||
    !Array.isArray(data.movements) ||
    !Array.isArray(data.closedShifts) ||
    !Array.isArray(expenses) ||
    !Array.isArray(staffAccruals) ||
    !Array.isArray(staffPayments) ||
    data.ledger.length +
      data.movements.length +
      data.closedShifts.length +
      expenses.length +
      staffAccruals.length +
      staffPayments.length >
      2000
  )
    throw new Error("Invalid accounting export");
  const localDay = new Intl.DateTimeFormat("en", {
    timeZone: data.timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const rowTime = (value: unknown) => {
    const iso = timestamp(value);
    const date = Object.fromEntries(
      localDay
        .formatToParts(new Date(iso))
        .map(({ type, value }) => [type, value]),
    );
    const day = date.year + "-" + date.month + "-" + date.day;
    if (day < scope.from || day > scope.through)
      throw new Error("Accounting row outside the selected period");
    return iso;
  };
  const rows: string[][] = [
    [
      "group",
      "record_id",
      "timestamp_utc",
      "currency",
      "record_type",
      "recorded_tender",
      "amount_minor",
      "cash_shift_id",
      "reversal_of_id",
      "opening_minor",
      "expected_closing_minor",
      "counted_closing_minor",
      "variance_minor",
      "expense_effective_day",
      "related_drawer_movement_id",
      "original_charge_id",
    ],
  ];
  const append = (
    group: string,
    source: unknown[],
    fields: (r: Record<string, unknown>) => string[],
  ) => {
    const seen = new Set<string>();
    for (const item of source) {
      const entry = object(item);
      const recordId = id(entry.id);
      if (seen.has(recordId)) throw new Error("Duplicate accounting record");
      seen.add(recordId);
      const columns = fields(entry);
      if (group !== "EXPENSE") columns.push("");
      columns.push(
        group === "STAFF_PAYMENT" && entry.drawerId !== null
          ? id(entry.drawerId)
          : "",
      );
      columns.push(
        group === "LEDGER" &&
          entry.type === "REFUND" &&
          entry.originalChargeId != null
          ? id(entry.originalChargeId)
          : "",
      );
      rows.push([group, recordId, ...columns]);
    }
  };
  append("LEDGER", data.ledger, (row) => [
    rowTime(row.createdAt),
    currencyCode(row.currency),
    enumValue(row.type, ledgerTypes),
    row.tenderMethod === null ? "" : enumValue(row.tenderMethod, tenders),
    minor(row.amountMinor, true),
    row.cashShiftId === null ? "" : id(row.cashShiftId),
    row.reversalOfId === null ? "" : id(row.reversalOfId),
    "",
    "",
    "",
    "",
  ]);
  append("DRAWER", data.movements, (row) => [
    rowTime(row.createdAt),
    currencyCode(row.currency),
    enumValue(row.direction, ["IN", "OUT"]),
    "CASH",
    minor(row.amountMinor),
    id(row.shiftId),
    "",
    "",
    "",
    "",
    "",
  ]);
  append("CLOSED_SHIFT", data.closedShifts, (row) => [
    rowTime(row.closedAt),
    currencyCode(row.currency),
    "CLOSED",
    "CASH",
    "",
    id(row.id),
    "",
    minor(row.openingMinor),
    numeric(row.expectedClosingMinor),
    numeric(row.countedClosingMinor),
    numeric(row.closingVarianceMinor, true),
  ]);
  append("EXPENSE", expenses, (row) => {
    const day = row.day;
    if (!validDay(day) || day < scope.from || day > scope.through)
      throw new Error("Expense outside the selected period");
    const reversal = row.reversalOfId === null ? "" : id(row.reversalOfId);
    const amount = minor(row.amountMinor);
    return [
      timestamp(row.createdAt),
      enumValue(row.currency, ["TRY"]),
      enumValue(row.category, [
        "RENT",
        "UTILITIES",
        "SUPPLIES",
        "SERVICES",
        "OTHER",
      ]),
      "",
      reversal ? "-" + amount : amount,
      "",
      reversal,
      "",
      "",
      "",
      "",
      day,
    ];
  });
  append("STAFF_ACCRUAL", staffAccruals, (row) => [
    rowTime(row.createdAt),
    currencyCode(row.currency),
    enumValue(row.type, ["COMMISSION", "BONUS"]),
    "",
    minor(row.amountMinor),
    "",
    "",
    "",
    "",
    "",
    "",
  ]);
  const drawerById = new Map(
    data.movements.map((item: unknown) => {
      const row = object(item);
      return [id(row.id), row] as const;
    }),
  );
  append("STAFF_PAYMENT", staffPayments, (row) => {
    const method = enumValue(row.method, ["CASH", "BANK_TRANSFER"]);
    const drawerId = row.drawerId === null ? null : id(row.drawerId);
    if ((method === "CASH") !== Boolean(drawerId))
      throw new Error("Staff payment tender does not match the drawer link");
    const drawer = drawerId ? drawerById.get(drawerId) : null;
    if (
      drawer &&
      (drawer.direction !== "OUT" ||
        drawer.currency !== row.currency ||
        drawer.amountMinor !== row.amountMinor)
    )
      throw new Error("Staff payment and cash movement do not reconcile");
    return [
      rowTime(row.createdAt),
      currencyCode(row.currency),
      "PAYMENT",
      method,
      minor(row.amountMinor),
      "",
      "",
      "",
      "",
      "",
      "",
    ];
  });
  // Identifiers can start with a hyphen; protect spreadsheet formula parsing without changing amounts.
  const cell = (value: string) => '"' + value.replace(/"/g, '""') + '"';
  const csv =
    rows
      .map((row, index) =>
        row
          .map((value, column) =>
            cell(
              index > 0 &&
                [1, 7, 8, 14, 15].includes(column) &&
                /^[-+=@]/.test(value)
                ? "'" + value
                : value,
            ),
          )
          .join(","),
      )
      .join("\r\n") + "\r\n";
  return { csv, rowCount: rows.length - 1 };
}

export async function readAccountingExport(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
) {
  range(scope);
  const dates = new URLSearchParams({
    from: scope.from,
    through: scope.through,
  });
  const result = await api.request<unknown>(
    `/businesses/${scope.businessId}/financial/accounting-export?${dates}`,
  );
  return accountingCsv(result, scope);
}
