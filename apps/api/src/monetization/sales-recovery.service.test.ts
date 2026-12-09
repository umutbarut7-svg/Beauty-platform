import { describe, expect, it, vi } from "vitest";
import {
  SalesRecoveryService,
  parseSalesCommand,
} from "./sales-recovery.service.js";
const user = {
  id: "actor",
  email: "a@example.test",
  role: "BUSINESS_OWNER" as const,
};
const command = {
  kind: "collection",
  saleId: "sale",
  retail: true,
  method: "POS",
  amountMinor: "250",
};
const row = {
  id: "operation",
  domain: "SALES",
  businessId: "a",
  actorId: "actor",
  requestId: "req",
  status: "PREPARED",
  resultId: null,
  command,
  createdAt: new Date(),
};
function fixture() {
  const journal = {
    findFirst: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
    findUnique: vi.fn(),
    create: vi.fn().mockResolvedValue(row),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
  };
  const db = {
    cashRecoveryOperation: journal,
    business: { findUnique: vi.fn().mockResolvedValue({ currency: "TRY" }) },
    appointmentTicket: { findFirst: vi.fn().mockResolvedValue({ id: "sale" }) },
    $queryRawUnsafe: vi.fn(),
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const finance = {
    collectAppointment: vi.fn(),
    createAppointmentTicket: vi.fn(),
    createRetailTicket: vi.fn(),
    returnTicketLine: vi.fn(),
  };
  const earnings = { commission: vi.fn(), bonus: vi.fn(), payment: vi.fn() };
  const performance = { recordRate: vi.fn() };
  return {
    journal,
    db,
    finance,
    permissions,
    earnings,
    performance,
    service: new SalesRecoveryService(
      db as never,
      permissions as never,
      finance as never,
      earnings as never,
      performance as never,
    ),
  };
}
describe("sales recovery", () => {
  it("rejects arbitrary routes, duplicate allocations and unquoted products", () => {
    for (const input of [
      { ...command, path: "/refunds" },
      { ...command, amountMinor: "-1" },
      {
        kind: "ticket",
        appointmentId: null,
        businessCustomerId: null,
        products: [{ productId: "p", quantity: 1 }],
      },
      {
        kind: "return",
        ticketId: "t",
        position: 1,
        quantity: 1,
        restock: false,
        reason: "iade",
        waivedMinor: "0",
        allocations: [
          { originalEntryId: "c", amountMinor: "1" },
          { originalEntryId: "c", amountMinor: "1" },
        ],
      },
    ])
      expect(() => parseSalesCommand(input)).toThrow();
  });
  it("prepares without dispatch and shares the cash pending lock", async () => {
    const { service, journal, finance, db } = fixture();
    await expect(
      service.prepare(user, "a", "req", command),
    ).resolves.toMatchObject({ status: "PREPARED" });
    expect(db.$queryRawUnsafe).toHaveBeenCalledWith(
      expect.any(String),
      JSON.stringify(["cash-recovery", "a", "actor"]),
    );
    expect(finance.collectAppointment).not.toHaveBeenCalled();
    journal.findFirst.mockResolvedValueOnce({ ...row, domain: "CASH" });
    await expect(service.prepare(user, "a", "other", command)).rejects.toThrow(
      "Resolve the existing",
    );
  });
  it("rejects cross-tenant targets before preparation", async () => {
    const { service, journal, db } = fixture();
    db.appointmentTicket.findFirst.mockResolvedValueOnce(null);
    await expect(service.prepare(user, "b", "req", command)).rejects.toThrow(
      "Ticket not found",
    );
    expect(journal.create).not.toHaveBeenCalled();
  });
  it("resumes the identical collection key and stores the exact result ID", async () => {
    const { service, journal, finance } = fixture();
    journal.findFirst
      .mockResolvedValueOnce(row)
      .mockResolvedValueOnce({ ...row, status: "DISPATCHED" })
      .mockResolvedValueOnce({
        ...row,
        status: "COMPLETED",
        resultId: "charge",
      });
    finance.collectAppointment
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({
        id: "charge",
        businessId: "a",
        currency: "TRY",
        method: "POS",
        amountMinor: "250",
        ticketId: "sale",
      });
    await expect(service.execute(user, "a", "operation")).rejects.toThrow(
      "network",
    );
    await expect(
      service.execute(user, "a", "operation"),
    ).resolves.toMatchObject({ status: "COMPLETED", resultId: "charge" });
    expect(finance.collectAppointment.mock.calls).toEqual(
      Array(2).fill([
        user,
        "a",
        "sale",
        "POS",
        "250",
        "sales-operation",
        true,
        "TRY",
      ]),
    );
  });
  it("rejects mismatched receipt and cannot cancel a dispatched operation", async () => {
    const { service, journal, finance } = fixture();
    journal.findFirst.mockResolvedValue(row);
    finance.collectAppointment.mockResolvedValue({
      id: "charge",
      businessId: "b",
    });
    await expect(service.execute(user, "a", "operation")).rejects.toThrow(
      "receipt mismatch",
    );
    expect(journal.updateMany).toHaveBeenCalledTimes(1);
    journal.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(
      service.cancelPrepared(user, "a", "operation"),
    ).rejects.toThrow("undispatched");
  });
  it("reads completed results without executing or exposing cash commands", async () => {
    const { service, journal, finance } = fixture();
    journal.findFirst.mockResolvedValue({ ...row, domain: "CASH" });
    journal.findMany.mockResolvedValue([
      { ...row, status: "COMPLETED", resultId: "charge" },
    ]);
    await expect(service.pending(user, "a")).resolves.toMatchObject({
      operation: null,
      blockedByOtherDomain: true,
      completed: [{ resultId: "charge" }],
    });
    expect(finance.collectAppointment).not.toHaveBeenCalled();
  });
});

it("uses the same durable key and original quote for a recovered retail ticket", async () => {
  const { service, journal, finance } = fixture();
  const products = [
    {
      productId: "p",
      quantity: 2,
      expectedRevision: 3,
      expectedUnitAmountMinor: "125",
    },
  ];
  const ticketCommand = {
    kind: "ticket",
    appointmentId: null,
    businessCustomerId: "customer",
    products,
  };
  const pendingRow = { ...row, command: ticketCommand };
  journal.findFirst.mockResolvedValueOnce(pendingRow).mockResolvedValueOnce({
    ...pendingRow,
    status: "COMPLETED",
    resultId: "ticket",
  });
  finance.createRetailTicket.mockResolvedValue({
    ticket: {
      id: "ticket",
      businessId: "a",
      currency: "TRY",
      appointmentId: null,
      retailRequestId: "sales-operation",
      businessCustomerId: "customer",
      lines: [
        {
          kind: "PRODUCT",
          referenceId: "p",
          quantity: 2,
          unitAmountMinor: "125",
        },
      ],
    },
  });
  await expect(service.execute(user, "a", "operation")).resolves.toMatchObject({
    resultId: "ticket",
  });
  expect(finance.createRetailTicket).toHaveBeenCalledExactlyOnceWith(
    user,
    "a",
    {
      products,
      currency: "TRY",
      requestId: "sales-operation",
      businessCustomerId: "customer",
    },
    "TRY",
  );
});
it("pins the original return allocation, quantity, restock and unpaid waiver before completion", async () => {
  const { service, journal, finance } = fixture();
  const command = {
    kind: "return",
    ticketId: "ticket",
    position: 1,
    quantity: 1,
    restock: true,
    reason: "İade",
    waivedMinor: "100",
    allocations: [{ originalEntryId: "charge", amountMinor: "150" }],
  };
  journal.findFirst
    .mockResolvedValueOnce({ ...row, command })
    .mockResolvedValueOnce({
      ...row,
      command,
      status: "COMPLETED",
      resultId: "return-id",
    });
  finance.returnTicketLine.mockResolvedValue({
    id: "return-id",
    businessId: "a",
    ticketId: "ticket",
    position: 1,
    quantity: 1,
    restocked: true,
    waivedMinor: "100",
  });
  await expect(service.execute(user, "a", "operation")).resolves.toMatchObject({
    resultId: "return-id",
  });
  expect(finance.returnTicketLine).toHaveBeenCalledExactlyOnceWith(
    user,
    "a",
    "ticket",
    1,
    {
      requestId: "sales-operation",
      quantity: 1,
      restock: true,
      reason: "İade",
      allocations: command.allocations,
    },
    { currency: "TRY", waivedMinor: "100" },
  );
});

describe("staff recovery", () => {
  it("rejects malformed staff commands and unnormalized payment reference", () => {
    for (const c of [
      {
        kind: "staff-payment",
        staffId: "staff",
        earningId: "e",
        method: "POS",
        reference: "REF",
        amountMinor: "100",
      },
      {
        kind: "staff-payment",
        staffId: "staff",
        earningId: "e",
        method: "CASH",
        reference: " ref ",
        amountMinor: "100",
      },
      {
        kind: "staff-rate",
        staffId: "staff",
        basisPoints: 10001,
        reason: "test",
      },
      {
        kind: "staff-bonus",
        staffId: "staff",
        amountMinor: "0",
        reason: "test",
      },
    ])
      expect(() => parseSalesCommand(c)).toThrow();
  });
  it("reuses the same staff payment identity and expected amount after failure", async () => {
    const { service, journal, earnings } = fixture();
    const command = {
      kind: "staff-payment",
      staffId: "staff",
      earningId: "earning",
      method: "CASH",
      reference: "REF-1",
      amountMinor: "250",
    };
    const staffRow = { ...row, command };
    journal.findFirst
      .mockResolvedValueOnce(staffRow)
      .mockResolvedValueOnce({ ...staffRow, status: "DISPATCHED" })
      .mockResolvedValueOnce({
        ...staffRow,
        status: "COMPLETED",
        resultId: "earning",
      });
    earnings.payment
      .mockRejectedValueOnce(new Error("lost response"))
      .mockResolvedValueOnce({
        id: "earning",
        businessId: "a",
        staffId: "staff",
        currency: "TRY",
        amountMinor: "250",
        payment: { actorId: "actor", method: "CASH", reference: "REF-1" },
      });
    await expect(service.execute(user, "a", "operation")).rejects.toThrow(
      "lost response",
    );
    await expect(
      service.execute(user, "a", "operation"),
    ).resolves.toMatchObject({ resultId: "earning" });
    expect(earnings.payment.mock.calls).toEqual(
      Array(2).fill([
        user,
        "a",
        "staff",
        "earning",
        { method: "CASH", reference: "REF-1" },
        { currency: "TRY", amountMinor: "250" },
      ]),
    );
  });
  it("pins the original bonus key and rejects a foreign receipt", async () => {
    const { service, journal, earnings } = fixture();
    journal.findFirst.mockResolvedValue({
      ...row,
      command: {
        kind: "staff-bonus",
        staffId: "staff",
        amountMinor: "250",
        reason: "Prim",
      },
    });
    earnings.bonus.mockResolvedValue({
      id: "e",
      businessId: "b",
      staffId: "staff",
      currency: "TRY",
      amountMinor: "250",
      reason: "Prim",
      actorId: "actor",
      appointmentId: null,
    });
    await expect(service.execute(user, "a", "operation")).rejects.toThrow(
      "receipt mismatch",
    );
    expect(earnings.bonus).toHaveBeenCalledExactlyOnceWith(user, "a", "staff", {
      amountMinor: "250",
      currency: "TRY",
      reason: "Prim",
      requestId: "sales-operation",
    });
    expect(journal.updateMany).toHaveBeenCalledTimes(1);
  });
  it("records the same rate request and validates the returned rate", async () => {
    const { service, journal, performance } = fixture();
    const staffRow = {
      ...row,
      command: {
        kind: "staff-rate",
        staffId: "staff",
        basisPoints: 1500,
        reason: "Yeni oran",
      },
    };
    journal.findFirst.mockResolvedValueOnce(staffRow).mockResolvedValueOnce({
      ...staffRow,
      status: "COMPLETED",
      resultId: "rate",
    });
    performance.recordRate.mockResolvedValue({
      id: "rate",
      businessId: "a",
      staffId: "staff",
      actorId: "actor",
      requestId: "sales-operation",
      basisPoints: 1500,
      reason: "Yeni oran",
    });
    await expect(
      service.execute(user, "a", "operation"),
    ).resolves.toMatchObject({ resultId: "rate" });
  });
  it("preserves the appointment identity for commission recovery", async () => {
    const { service, journal, earnings } = fixture();
    const staffRow = {
      ...row,
      command: {
        kind: "staff-commission",
        staffId: "staff",
        appointmentId: "appt",
      },
    };
    journal.findFirst.mockResolvedValueOnce(staffRow).mockResolvedValueOnce({
      ...staffRow,
      status: "COMPLETED",
      resultId: "earning",
    });
    earnings.commission.mockResolvedValue({
      id: "earning",
      businessId: "a",
      staffId: "staff",
      currency: "TRY",
      appointmentId: "appt",
    });
    await expect(
      service.execute(user, "a", "operation"),
    ).resolves.toMatchObject({ resultId: "earning" });
    expect(earnings.commission).toHaveBeenCalledExactlyOnceWith(
      user,
      "a",
      "staff",
      "appt",
      "TRY",
    );
  });
});
