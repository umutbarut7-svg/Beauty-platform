import { describe, expect, it, vi } from "vitest";
import {
  parseCashDesk,
  tryMinor,
  writeCashCommand,
  readCashMovements,
  writeCashMovement,
} from "./financial-cash";
const shift = {
  id: "shift",
  businessId: "a",
  currency: "TRY",
  openingMinor: "10000",
  expectedClosingMinor: "12000",
  countedClosingMinor: null,
  closingVarianceMinor: null,
  openedAt: "2026-12-09T09:00:00Z",
  closedAt: null,
};
describe("cash desk contract", () => {
  it("uses exact decimal input and rejects separators, negative amounts and excessive precision", () => {
    expect(tryMinor("125,50")).toBe("12550");
    expect(tryMinor("9007199254740993.01")).toBe("900719925474099301");
    for (const value of ["1.000,00", "-1", "1e3", "1.001"])
      expect(() => tryMinor(value)).toThrow();
  });
  it("rejects foreign shifts and mismatched currency", () => {
    const base = {
      businessId: "a",
      currency: "TRY",
      current: shift,
      lastClosed: null,
      movements: [],
    };
    expect(parseCashDesk(base, "a").current?.expectedClosingMinor).toBe(
      "12000",
    );
    expect(() => parseCashDesk(base, "b")).toThrow();
    expect(() => parseCashDesk({ ...base, currency: "EUR" }, "a")).toThrow();
  });
  it("validates counted cash against the server's signed difference", () => {
    const closed = {
      ...shift,
      countedClosingMinor: "11000",
      closingVarianceMinor: "-1000",
      closedAt: "2026-12-09T10:00:00Z",
    };
    const base = {
      businessId: "a",
      currency: "TRY",
      current: null,
      lastClosed: closed,
      movements: [],
    };
    expect(parseCashDesk(base, "a").lastClosed?.closingVarianceMinor).toBe(
      "-1000",
    );
    expect(() =>
      parseCashDesk(
        { ...base, lastClosed: { ...closed, closingVarianceMinor: "1000" } },
        "a",
      ),
    ).toThrow();
  });
  it("does not retry a failed write and rejects a foreign receipt", async () => {
    const request = vi.fn().mockResolvedValue({ ...shift, businessId: "b" });
    await expect(
      writeCashCommand({ request }, "a", {
        kind: "open",
        amountMinor: "10000",
      }),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/cash-shift",
      "POST",
      { amountMinor: "10000", currency: "TRY" },
    );
  });
});

describe("cash movements", () => {
  const row = {
    id: "movement",
    businessId: "a",
    shiftId: "shift",
    currency: "TRY",
    direction: "OUT",
    amountMinor: "100",
    reason: "Nakit çıkış",
    createdAt: "2026-12-09T09:00:00Z",
  };
  it("rejects a foreign shift and nonadvancing cursor", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        businessId: "a",
        shiftId: "foreign",
        currency: "TRY",
        items: [row],
        nextCursor: null,
      })
      .mockResolvedValueOnce({
        businessId: "a",
        shiftId: "shift",
        currency: "TRY",
        items: [row],
        nextCursor: null,
      });
    await expect(
      readCashMovements({ request }, "a", "shift", "TRY"),
    ).rejects.toThrow();
    await expect(
      readCashMovements({ request }, "a", "shift", "TRY", "movement"),
    ).rejects.toThrow();
  });
  it("submits a scoped immutable movement with a request key", async () => {
    const request = vi.fn().mockResolvedValue(row);
    const command = {
      shiftId: "shift",
      direction: "OUT" as const,
      amountMinor: "100",
      reason: "Nakit çıkış",
      requestId: "request",
    };
    await writeCashMovement({ request }, "a", command);
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/businesses/a/financial/cash-shift/shift/movements",
      "POST",
      {
        direction: "OUT",
        amountMinor: "100",
        reason: "Nakit çıkış",
        requestId: "request",
      },
    );
    await expect(
      writeCashMovement({ request }, "a", { ...command, amountMinor: "0" }),
    ).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });
  it("never retries a rejected movement automatically", async () => {
    const request = vi.fn().mockRejectedValue(new Error("network"));
    await expect(
      writeCashMovement({ request }, "a", {
        shiftId: "shift",
        direction: "OUT",
        amountMinor: "100",
        reason: "Nakit çıkış",
        requestId: "request",
      }),
    ).rejects.toThrow("network");
    expect(request).toHaveBeenCalledTimes(1);
  });
});
