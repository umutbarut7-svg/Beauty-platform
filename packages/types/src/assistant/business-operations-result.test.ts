import { describe, expect, it } from "vitest";
import { businessOperationsResult } from "./business-operations-result.js";

describe("business operations results", () => {
  it("opens existing stock records and preserves fractional stock", () => {
    expect(
      businessOperationsResult("inventory.low_stock", {
        hasMore: false,
        products: [
          {
            name: "Şampuan",
            unit: "ML",
            quantity: 0.125,
            minimumShortfall: "0.875",
          },
          { name: "Fırça", unit: "UNIT", quantity: 0 },
        ],
      }),
    ).toMatchObject({
      destination: "inventory",
      detail: expect.stringContaining("1 ürün tükendi"),
      rows: [
        "Şampuan · 0,125 ml · Stok eşiğine 0,875 ml eksik",
        "Fırça · Stok tükendi",
      ],
    });
  });
  it("keeps currencies separate and distinguishes missing data from a shortfall", () => {
    const currencies = [
      { currency: "TRY", status: "AVAILABLE", expenseStatus: "NEGATIVE" },
      { currency: "USD", status: "INSUFFICIENT_DATA" },
    ];
    const value = { horizonDays: 30, hasMore: false, currencies };
    expect(
      businessOperationsResult("financial.forecast_summary", value),
    ).toMatchObject({
      destination: "finance",
      detail: expect.stringContaining("TRY için gider"),
      rows: [
        "TRY · Kayıtlı giderler tahmini net geliri aşıyor.",
        "USD · Gelir tahmini için yeterli kayıt yok.",
      ],
    });
    expect(
      businessOperationsResult("financial.forecast_summary", {
        ...value,
        currencies: [currencies[0], currencies[0]],
      }),
    ).toBeNull();
  });
});

it("turns day close counts into the finance shortcut and rejects invalid counts", () => {
  const summary = {
    day: "2026-12-16",
    open: 1,
    balanced: 0,
    discrepancy: 2,
    netExpenseRecorded: true,
  };
  expect(
    businessOperationsResult("financial.daily_close_status", summary),
  ).toMatchObject({
    destination: "daily-close",
    rows: ["1 açık kasa", "2 sayım farkı olan kapanış"],
  });
  expect(
    businessOperationsResult("financial.daily_close_status", {
      ...summary,
      discrepancy: -1,
    }),
  ).toBeNull();
});

it("shows first observed and earlier customers without counting visits as unique people", () => {
  const result = {
    metric: "COMPLETED_BOOKINGS",
    since: "2026-11-16T12:00:00Z",
    until: "2026-12-16T12:00:00Z",
    bookings: "7",
    customers: "5",
    firstObservedCustomers: "3",
  };
  expect(
    businessOperationsResult("growth.completed_booking_summary", result),
  ).toMatchObject({
    destination: "acquisition",
    rows: [
      "7 tamamlanan randevu",
      "3 ilk hizmeti kayıtlarda bu dönemde görülen müşteri",
      "2 daha önce hizmet almış müşteri",
    ],
  });
  expect(
    businessOperationsResult("growth.completed_booking_summary", {
      ...result,
      firstObservedCustomers: "8",
    }),
  ).toBeNull();
});
