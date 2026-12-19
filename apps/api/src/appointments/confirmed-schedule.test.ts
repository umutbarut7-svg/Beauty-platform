/* eslint-disable @typescript-eslint/no-explicit-any */
import "reflect-metadata";
import { describe, it, expect, vi } from "vitest";
import { AppointmentsService } from "./appointments.service.js";
const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const hours = [
  {
    dayOfWeek: "MONDAY" as const,
    startTime: "09:00",
    endTime: "18:00",
    isActive: true,
  },
];
const start = "2099-01-05T09:00:00.000Z",
  end = "2099-01-05T10:00:00.000Z";
function fixture(batch = false) {
  const working: any[] = [
      {
        id: "h",
        businessId: "b",
        staffId: "s",
        businessMemberId: null,
        ...hours[0],
      },
    ],
    off: any[] = [];
  if (batch) working.length = 0;
  const booked: any[] = [];
  const tx = {
    $queryRawUnsafe: vi.fn(),
    staff: {
      findFirst: vi.fn(async ({ where }: any) =>
        where.businessId === "b" &&
        (where.id === "s" || (batch && where.id === "t"))
          ? { id: where.id, userId: null }
          : null,
      ),
    },
    business: {
      findUnique: vi.fn(async () => ({ timezone: "Europe/Istanbul" })),
    },
    staffWorkingHour: {
      findMany: vi.fn(async ({ where }: any) =>
        batch
          ? working.filter((h) =>
              where.OR.some((o: any) => o.staffId === h.staffId),
            )
          : [...working],
      ),
      deleteMany: vi.fn(async ({ where }: any) => {
        if (batch) {
          for (let i = working.length - 1; i >= 0; i--)
            if (working[i].staffId === where.staffId) working.splice(i, 1);
        } else working.length = 0;
        return { count: 1 };
      }),
      createMany: vi.fn(async ({ data }: any) => {
        working.push(
          ...data.map((h: any, i: number) => ({
            ...h,
            id: h.staffId + "-new" + i,
          })),
        );
      }),
    },
    staffTimeOff: {
      findMany: vi.fn(async () => [...off]),
      create: vi.fn(async ({ data }: any) => {
        off.push({
          ...data,
          id: "off",
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }),
      deleteMany: vi.fn(async () => {
        off.length = 0;
        return { count: 1 };
      }),
    },
    appointment: { findMany: vi.fn(async () => booked) },
    auditLog: { create: vi.fn() },
  };
  const transaction = vi.fn(async (fn: any) => fn(tx));
  const access = vi.fn(),
    service = new AppointmentsService(
      { ...tx, $transaction: transaction } as never,
      { assertBusinessAccess: access } as never,
      {} as never,
    );
  return { service, tx, working, off, booked, access, transaction };
}
describe("confirmed staff schedules", () => {
  it("rejects stale and overlapping hours before writes", async () => {
    const { service, tx } = fixture();
    const snapshot = await service.confirmedSchedule(user, "b", "s");
    await expect(
      service.confirmedHours(user, "b", "s", {
        hours,
        expectedRevision: "a".repeat(64),
      }),
    ).rejects.toThrow("changed");
    await expect(
      service.confirmedHours(user, "b", "s", {
        hours: [...hours, { ...hours[0]!, startTime: "17:00" }],
        expectedRevision: snapshot.revision,
      }),
    ).rejects.toThrow("overlap");
    expect(tx.staffWorkingHour.deleteMany).not.toHaveBeenCalled();
    await expect(
      service.confirmedHours(user, "b", "s", {
        hours,
        expectedRevision: snapshot.revision,
      }),
    ).resolves.toMatchObject({ staffId: "s" });
    expect(tx.$queryRawUnsafe).toHaveBeenCalledWith(expect.any(String), "b:s");
  });
  it("protects an appointment including its service buffers and blocks foreign staff", async () => {
    const { service, tx, booked } = fixture();
    booked.push({
      startsAt: new Date(start),
      endsAt: new Date(end),
      service: { bufferBeforeMinutes: 15, bufferAfterMinutes: 15 },
    });
    const snapshot = await service.confirmedSchedule(user, "b", "s");
    await expect(
      service.confirmedHours(user, "b", "s", {
        hours: [],
        expectedRevision: snapshot.revision,
      }),
    ).rejects.toThrow("active appointment");
    await expect(
      service.confirmedTimeOff(user, "b", "s", {
        startsAt: "2099-01-05T08:50:00.000Z",
        endsAt: start,
        expectedRevision: snapshot.revision,
      }),
    ).rejects.toThrow("active appointment");
    await expect(service.confirmedSchedule(user, "other", "s")).rejects.toThrow(
      "not found",
    );
    expect(tx.staffTimeOff.create).not.toHaveBeenCalled();
    expect(tx.staffWorkingHour.deleteMany).not.toHaveBeenCalled();
  });
  it("adds and removes a future interval using current revision and audit", async () => {
    const { service, tx } = fixture();
    const first = await service.confirmedSchedule(user, "b", "s");
    const next = await service.confirmedTimeOff(user, "b", "s", {
      startsAt: start,
      endsAt: end,
      type: "BREAK",
      expectedRevision: first.revision,
    });
    expect(next.timeOff).toHaveLength(1);
    await expect(
      service.confirmedTimeOff(user, "b", "s", {
        startsAt: start,
        endsAt: end,
        expectedRevision: first.revision,
      }),
    ).rejects.toThrow("changed");
    await expect(
      service.confirmedRemoveTimeOff(user, "b", "s", "off", next.revision),
    ).resolves.toMatchObject({ timeOff: [] });
    expect(tx.auditLog.create).toHaveBeenCalledTimes(2);
  });
});

it("confirms all reviewed shifts in one transaction and never rewrites existing plans", async () => {
  const { service, tx, working, transaction } = fixture(true);
  working.push({
    id: "existing",
    businessId: "b",
    staffId: "t",
    businessMemberId: null,
    ...hours[0],
  });
  const [a, b] = await Promise.all([
    service.confirmedSchedule(user, "b", "s"),
    service.confirmedSchedule(user, "b", "t"),
  ]);
  const entries = [
    { staffId: "s", expectedRevision: a.revision, hours },
    { staffId: "t", expectedRevision: b.revision, hours },
  ];
  await expect(
    service.confirmedHoursImport(user, "b", {
      expectedCount: 1,
      entries: [
        entries[0]!,
        { ...entries[1]!, expectedRevision: "e".repeat(64) },
      ],
    }),
  ).rejects.toThrow("changed");
  expect(tx.staffWorkingHour.createMany).not.toHaveBeenCalled();
  await expect(
    service.confirmedHoursImport(user, "b", { expectedCount: 2, entries }),
  ).rejects.toThrow("count changed");
  expect(tx.staffWorkingHour.createMany).not.toHaveBeenCalled();
  transaction.mockClear();
  await expect(
    service.confirmedHoursImport(user, "b", { expectedCount: 1, entries }),
  ).resolves.toMatchObject({
    businessId: "b",
    count: 1,
    schedules: expect.arrayContaining([
      expect.objectContaining({
        staffId: "s",
        hours: [expect.objectContaining(hours[0]!)],
      }),
      expect.objectContaining({
        staffId: "t",
        hours: [expect.objectContaining({ id: "existing" })],
      }),
    ]),
  });
  expect(transaction).toHaveBeenCalledTimes(1);
  expect(transaction).toHaveBeenCalledWith(
    expect.any(Function),
    expect.objectContaining({ isolationLevel: "Serializable" }),
  );
  expect(tx.staffWorkingHour.createMany).toHaveBeenCalledTimes(1);
  expect(tx.auditLog.create).toHaveBeenCalledTimes(1);
  await expect(
    service.confirmedHoursImport(user, "b", { expectedCount: 1, entries }),
  ).rejects.toThrow("changed");
  expect(tx.staffWorkingHour.createMany).toHaveBeenCalledTimes(1);
});
