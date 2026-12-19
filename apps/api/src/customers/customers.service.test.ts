/* eslint-disable @typescript-eslint/no-explicit-any */
import { ConflictException, NotFoundException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { CustomersService } from "./customers.service.js";

const owner = {
  id: "owner",
  email: "owner@test.invalid",
  role: "BUSINESS_OWNER" as const,
};
function fixture() {
  const customers = [
    {
      id: "customer-a",
      businessId: "a",
      firstName: "Ada",
      lastName: "Lovelace",
      phone: "+905551112233",
      email: "ada@example.test",
      createdAt: new Date(),
      archivedAt: null,
    },
    {
      id: "customer-b",
      businessId: "b",
      firstName: "Other",
      lastName: "Tenant",
      phone: "+905559999999",
      email: "other@example.test",
      createdAt: new Date(),
      archivedAt: null,
    },
  ];
  const notes: any[] = [];
  const tags: any[] = [
    { id: "tag-a", businessId: "a", name: "VIP", slug: "vip" },
    { id: "tag-b", businessId: "b", name: "Other", slug: "other" },
  ];
  const assignments: any[] = [];
  let lastList: any;
  const prisma: any = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    businessCustomer: {
      findFirst: async ({ where }: any) =>
        customers.find(
          (customer) =>
            customer.id === where.id &&
            customer.businessId === where.businessId,
        ) ??
        (where.OR
          ? customers.find(
              (customer) =>
                customer.businessId === where.businessId &&
                where.OR.some(
                  (condition: any) =>
                    condition.phone === customer.phone ||
                    condition.email === customer.email,
                ),
            )
          : null),
      findUnique: async ({ where }: any) =>
        customers.find(
          (item) =>
            item.id === where.businessId_id.id &&
            item.businessId === where.businessId_id.businessId,
        ) ?? null,
      create: async ({ data }: any) => ({ id: "created", ...data }),
      update: async ({ where, data }: any) => ({
        ...customers.find((item) => item.id === where.id),
        ...data,
      }),
      findMany: async (args: any) => {
        lastList = args;
        return customers.filter(
          (item) => item.businessId === args.where.businessId,
        );
      },
      count: async ({ where }: any) =>
        customers.filter((item) => item.businessId === where.businessId).length,
    },
    appointment: {
      findMany: async () => [
        { id: "appointment", businessCustomerId: "customer-a" },
      ],
      count: async ({ where }: any) => (where.status === "COMPLETED" ? 2 : 0),
      findFirst: async () => ({
        completedAt: new Date("2030-01-01T10:00:00Z"),
      }),
      groupBy: async () => [
        {
          currency: "TRY",
          _sum: { price: "250.00" },
          _avg: { price: "125.00" },
        },
      ],
    },
    customerNote: {
      create: async ({ data }: any) => {
        const note = {
          id: "note",
          updatedAt: new Date("2026-12-09T10:00:00Z"),
          ...data,
        };
        notes.push(note);
        return note;
      },
      findMany: async ({ where }: any) =>
        notes.filter(
          (note) =>
            note.businessId === where.businessId &&
            note.customerId === where.customerId,
        ),
      updateManyAndReturn: async ({ where, data }: any) =>
        notes
          .filter(
            (note) =>
              note.id === where.id &&
              note.businessId === where.businessId &&
              note.customerId === where.customerId &&
              (where.updatedAt === undefined ||
                note.updatedAt.getTime() === where.updatedAt.getTime()) &&
              (where.content === undefined || note.content === where.content),
          )
          .map((note) =>
            Object.assign(note, data, {
              updatedAt: new Date(note.updatedAt.getTime() + 1),
            }),
          ),
      deleteMany: async ({ where }: any) => {
        const index = notes.findIndex(
          (note) =>
            note.id === where.id &&
            note.businessId === where.businessId &&
            note.customerId === where.customerId,
        );
        return { count: index === -1 ? 0 : notes.splice(index, 1).length };
      },
    },
    customerTag: {
      findFirst: async ({ where }: any) =>
        tags.find(
          (tag) => tag.id === where.id && tag.businessId === where.businessId,
        ) ?? null,
      findMany: async ({ where }: any) =>
        tags.filter((tag) => tag.businessId === where.businessId),
      create: async ({ data }: any) => ({ id: "created-tag", ...data }),
      update: async ({ where, data }: any) => ({
        ...tags.find((tag) => tag.id === where.id),
        ...data,
      }),
      delete: async () => ({}),
    },
    customerTagAssignment: {
      create: async ({ data }: any) => {
        const value = { ...data };
        assignments.push(value);
        return value;
      },
      findFirst: async ({ where }: any) =>
        assignments.find(
          (item) =>
            item.businessId === where.businessId &&
            item.customerId === where.customerId &&
            item.tagId === where.tagId,
        ),
      delete: async () => ({}),
    },
    staff: {
      findFirst: async ({ where }: any) =>
        where.id === "staff-a" && where.businessId === "a"
          ? { id: "staff-a" }
          : null,
    },
  };
  const permissions: any = {
    assertBusinessAccess: async (_user: any, businessId: string) => {
      if (businessId === "forbidden") throw new Error("Business access denied");
    },
  };
  return {
    service: new CustomersService(prisma, permissions),
    prisma,
    permissions,
    getLastList: () => lastList,
  };
}

describe("CustomersService", () => {
  it("continues customer history across equal timestamps without losing the next record", async () => {
    const { service, prisma } = fixture();
    const startsAt = new Date("2026-12-01T10:00:00Z");
    const first = { id: "r-b", startsAt };
    const second = { id: "r-a", startsAt };
    prisma.appointment.findMany = vi
      .fn()
      .mockResolvedValueOnce([first, second])
      .mockResolvedValueOnce([second]);
    prisma.appointment.findFirst = vi.fn().mockResolvedValue(first);

    await expect(
      service.historyPage(owner, "a", "customer-a", { limit: 1 }),
    ).resolves.toEqual({
      items: [first],
      nextCursor: "r-b",
    });
    await expect(
      service.historyPage(owner, "a", "customer-a", { after: "r-b", limit: 1 }),
    ).resolves.toEqual({
      items: [second],
      nextCursor: null,
    });
    expect(prisma.appointment.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        where: {
          businessId: "a",
          businessCustomerId: "customer-a",
          OR: [{ startsAt: { lt: startsAt } }, { startsAt, id: { lt: "r-b" } }],
        },
        orderBy: [{ startsAt: "desc" }, { id: "desc" }],
        take: 2,
      }),
    );
  });

  it("rejects a customer history cursor outside the current customer and business", async () => {
    const { service, prisma } = fixture();
    prisma.appointment.findFirst = vi.fn().mockResolvedValue(null);
    prisma.appointment.findMany = vi.fn();

    await expect(
      service.historyPage(owner, "a", "customer-a", {
        after: "foreign",
        limit: 1,
      }),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.appointment.findFirst).toHaveBeenCalledWith({
      where: {
        id: "foreign",
        businessId: "a",
        businessCustomerId: "customer-a",
      },
      select: { id: true, startsAt: true },
    });
    expect(prisma.appointment.findMany).not.toHaveBeenCalled();
  });

  it("creates normalized tenant customers and rejects duplicate contacts", async () => {
    const { service } = fixture();
    await expect(
      service.create(owner, "a", {
        firstName: " Grace ",
        lastName: " Hopper ",
        phone: "+90 (555) 222-3344",
        email: "GRACE@EXAMPLE.TEST",
      }),
    ).resolves.toMatchObject({
      businessId: "a",
      firstName: "Grace",
      phone: "+905552223344",
      email: "grace@example.test",
    });
    await expect(
      service.create(owner, "a", {
        firstName: "Ada",
        lastName: "Duplicate",
        email: "ADA@example.test",
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it("never resolves a customer through another tenant", async () => {
    const { service } = fixture();
    await expect(
      service.detail(owner, "a", "customer-b"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it("uses bounded pagination and prefix search", async () => {
    const current = fixture();
    const result = await current.service.list(owner, "a", {
      search: "Ad",
      page: 2,
      limit: 10,
      sort: "name",
      direction: "asc",
      archived: false,
    });
    expect(result).toMatchObject({ page: 2, limit: 10, total: 1 });
    expect(current.getLastList()).toMatchObject({ skip: 10, take: 10 });
  });
  it("returns appointment history and safe completed-value aggregates", async () => {
    await expect(
      fixture().service.detail(owner, "a", "customer-a"),
    ).resolves.toMatchObject({
      summary: {
        completedAppointments: 2,
        totalVisits: 2,
        completedAppointmentValue: "250.00",
      },
      recentAppointments: [{ id: "appointment" }],
    });
  });
  it.each([
    ["2026-11-20", "2026-11-10", "2026-11-20"],
    ["2026-11-10", "2026-11-20", "2026-11-20"],
    [null, "2026-11-20", "2026-11-20"],
    [null, null, null],
  ])(
    "selects the latest effective completed visit (%s, %s)",
    async (completion, legacy, expected) => {
      const { service, prisma } = fixture();
      const completedScope = {
        businessId: "a",
        businessCustomerId: "customer-a",
        status: "COMPLETED",
      };
      const findFirst = vi.fn(async ({ where, orderBy }) => {
        if (where.status !== "COMPLETED") return null;
        if (where.completedAt === null) {
          expect(orderBy).toEqual({ startsAt: "desc" });
          return legacy ? { startsAt: new Date(legacy) } : null;
        }
        expect(orderBy).toEqual({ completedAt: "desc" });
        return completion ? { completedAt: new Date(completion) } : null;
      });
      prisma.appointment.findFirst = findFirst;
      await expect(
        service.detail(owner, "a", "customer-a"),
      ).resolves.toMatchObject({
        summary: { lastVisitAt: expected ? new Date(expected) : null },
      });
      for (const completedAt of [null, { not: null }]) {
        expect(findFirst).toHaveBeenCalledWith(
          expect.objectContaining({
            where: { ...completedScope, completedAt },
          }),
        );
      }
    },
  );
  it("never adds completed appointment values across currencies", async () => {
    const { service, prisma } = fixture();
    prisma.appointment.groupBy = vi.fn().mockResolvedValue([
      { currency: "TRY", _sum: { price: "250.00" }, _avg: { price: "125.00" } },
      { currency: "EUR", _sum: { price: "40.00" }, _avg: { price: "40.00" } },
    ]);
    await expect(
      service.detail(owner, "a", "customer-a"),
    ).resolves.toMatchObject({
      summary: {
        completedAppointmentValue: null,
        totalSpend: null,
        averageSpend: null,
        completedValuesByCurrency: [
          { currency: "TRY", completedAppointmentValue: "250.00" },
          { currency: "EUR", completedAppointmentValue: "40.00" },
        ],
      },
    });
  });
  it("searches account email only on canonical profiles and escapes wildcard input", async () => {
    const current = fixture();
    await current.service.list(owner, "a", {
      search: "A_%",
      page: 1,
      limit: 25,
      sort: "name",
      direction: "asc",
      archived: false,
    });
    expect(current.getLastList().where).toMatchObject({
      businessId: "a",
      OR: expect.arrayContaining([
        {
          bookingProfile: true,
          userCustomer: {
            user: { email: { startsWith: "a\\_\\%", mode: "insensitive" } },
          },
        },
      ]),
    });
  });
  it("requires financial permission before reading the payment history", async () => {
    const { service, prisma, permissions } = fixture();
    permissions.assertBusinessAccess = vi.fn(
      async (_user: unknown, _business: string, permission: string) => {
        if (permission === "financial:read") throw new Error("Denied");
      },
    );
    prisma.$queryRawUnsafe = vi.fn();
    await expect(
      service.activity(owner, "a", "customer-a", {
        section: "payments",
        limit: 25,
      }),
    ).rejects.toThrow("Denied");
    expect(prisma.$queryRawUnsafe).not.toHaveBeenCalled();
  });
  it("rejects a foreign activity cursor before querying appointments", async () => {
    const { service, prisma } = fixture();
    prisma.appointment.findMany = vi.fn();
    const cursor = Buffer.from(
      JSON.stringify([
        "b",
        "customer-b",
        "appointments",
        new Date().toISOString(),
        "record",
      ]),
    ).toString("base64url");
    await expect(
      service.activity(owner, "a", "customer-a", {
        section: "appointments",
        limit: 25,
        cursor,
      }),
    ).rejects.toThrow("Invalid customer activity cursor");
    expect(prisma.appointment.findMany).not.toHaveBeenCalled();
  });
  it("updates only scoped DTO fields", async () => {
    await expect(
      fixture().service.update(owner, "a", "customer-a", {
        firstName: "Augusta",
        archived: true,
      }),
    ).resolves.toMatchObject({
      id: "customer-a",
      businessId: "a",
      firstName: "Augusta",
      archivedAt: expect.any(Date),
    });
  });
  it("isolates notes by both business and customer", async () => {
    const { service } = fixture();
    await service.addNote(owner, "a", "customer-a", {
      content: " Prefers mornings ",
    });
    await expect(
      service.listNotes(owner, "a", "customer-a"),
    ).resolves.toHaveLength(1);
    await expect(
      service.listNotes(owner, "b", "customer-a"),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it("keeps note writes scoped and returns not found after deletion", async () => {
    const { service } = fixture();
    const note = await service.addNote(owner, "a", "customer-a", {
      content: "Initial note",
    });
    await expect(
      service.updateNote(owner, "b", "customer-a", note.id, {
        content: "Other",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.deleteNote(owner, "a", "customer-b", note.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.updateNote(owner, "a", "customer-a", note.id, {
        content: " Updated ",
      }),
    ).resolves.toMatchObject({ id: note.id, content: "Updated" });
    await service.deleteNote(owner, "a", "customer-a", note.id);
    await expect(
      service.updateNote(owner, "a", "customer-a", note.id, {
        content: "Late",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.deleteNote(owner, "a", "customer-a", note.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it("rejects stale or foreign note revisions and applies only the confirmed content", async () => {
    const { service } = fixture();
    const note = await service.addNote(owner, "a", "customer-a", {
      content: "Original",
    });
    const dto = {
      content: "Revised",
      expectedContent: "Original",
      expectedUpdatedAt: note.updatedAt.toISOString(),
    };
    await expect(
      service.reviseNote(owner, "b", "customer-a", note.id, dto),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.reviseNote(owner, "a", "customer-a", note.id, dto),
    ).resolves.toMatchObject({ content: "Revised" });
    await expect(
      service.reviseNote(owner, "a", "customer-a", note.id, dto),
    ).rejects.toBeInstanceOf(ConflictException);
  });
  it("rejects stale and foreign name revisions with scoped atomic writes", async () => {
    const revision = "2026-12-09T10:00:00.000Z";
    const row = {
      id: "c",
      businessId: "a",
      firstName: "Ada",
      lastName: "Lovelace",
      updatedAt: new Date(revision),
      archivedAt: null,
      mergedIntoId: null,
    };
    const updateManyAndReturn = vi.fn(async ({ where, data }: any) => {
      if (
        where.id !== row.id ||
        where.businessId !== row.businessId ||
        where.updatedAt.getTime() !== row.updatedAt.getTime() ||
        row.archivedAt !== null ||
        row.mergedIntoId !== null
      )
        return [];
      Object.assign(row, data);
      return [row];
    });
    const access = vi.fn();
    const svc = new CustomersService(
      { businessCustomer: { updateManyAndReturn } } as any,
      { assertBusinessAccess: access } as any,
    );
    const dto = {
      firstName: "Ada",
      lastName: "Byron",
      expectedUpdatedAt: revision,
    };
    await expect(svc.reviseName(owner, "b", "c", dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
    await expect(svc.reviseName(owner, "a", "c", dto)).resolves.toMatchObject({
      lastName: "Byron",
    });
    await expect(svc.reviseName(owner, "a", "c", dto)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(access).toHaveBeenCalledWith(owner, "a", "customer:manage");
  });
  it("manages tenant-scoped tags and assignments", async () => {
    const { service } = fixture();
    await expect(
      service.createTag(owner, "a", { name: "New Client" }),
    ).resolves.toMatchObject({ slug: "new-client" });
    await expect(
      service.assignTag(owner, "a", "customer-a", "tag-a"),
    ).resolves.toMatchObject({ customerId: "customer-a", tagId: "tag-a" });
    await expect(
      service.assignTag(owner, "a", "customer-a", "tag-b"),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.removeTag(owner, "a", "customer-a", "tag-a"),
    ).resolves.toBeUndefined();
  });
  it("rejects preferred staff from another tenant", async () => {
    await expect(
      fixture().service.update(owner, "a", "customer-a", {
        preferredStaffId: "staff-b",
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
  it("rejects users without business access", async () => {
    await expect(
      fixture().service.list(owner, "forbidden", {
        page: 1,
        limit: 25,
        sort: "createdAt",
        direction: "desc",
        archived: false,
      }),
    ).rejects.toThrow("Business access denied");
  });
});
