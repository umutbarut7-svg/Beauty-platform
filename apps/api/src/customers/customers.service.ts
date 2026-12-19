/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { normalizeSlug } from "../businesses/slug.js";
import { crmNameMatchIds } from "./crm-search.js";
import type {
  CreateBusinessCustomerDto,
  ConfirmedCustomerCreateDto,
  ConfirmedNoteCreateDto,
  CreateCustomerNoteDto,
  CustomerListQueryDto,
  CustomerHistoryPageQueryDto,
  CustomerActivityQueryDto,
  UpdateBusinessCustomerDto,
  UpdateCustomerNoteDto,
  RevisionCustomerNoteDto,
  RevisionCustomerNameDto,
  RevisionCustomerContactDto,
  CreateCustomerTagDto,
  UpdateCustomerTagDto,
} from "./customer.dto.js";

import {
  CustomerActivityPage,
  customerAppointmentSelect,
  customerOperationSelect,
  customerPayments,
  customerRetailActivity,
  type CustomerAppointment,
  type CustomerOperation,
} from "./customer-activity.js";

@Injectable()
export class CustomersService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
  ) {}

  private async confirmedCreate(
    user: AuthenticatedUser,
    businessId: string,
    key: string,
    operation: "CUSTOMER" | "NOTE",
    payload: unknown,
    create: (tx: Prisma.TransactionClient) => Promise<string>,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        key,
      )
    )
      throw new BadRequestException("Invalid CRM request ID");
    const requestHash = createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this.prisma.$transaction(
          async (tx: Prisma.TransactionClient) => {
            await this.permissions.assertBusinessAccess(
              user,
              businessId,
              "customer:manage",
              tx,
            );
            const prior = await tx.crmCreateReceipt.findUnique({
              where: { businessId_key: { businessId, key } },
            });
            if (prior) {
              if (
                prior.actorId !== user.id ||
                prior.operation !== operation ||
                prior.requestHash !== requestHash
              )
                throw new ConflictException(
                  "CRM request ID reused with different input",
                );
              return {
                businessId,
                requestId: key,
                operation,
                resultId: prior.resultId,
              };
            }
            const resultId = await create(tx);
            await tx.crmCreateReceipt.create({
              data: {
                businessId,
                key,
                actorId: user.id,
                operation,
                requestHash,
                resultId,
              },
            });
            return { businessId, requestId: key, operation, resultId };
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2002", "P2034"].includes(error.code)
        ) {
          if (attempt < 2) continue;
          throw new ConflictException(
            "CRM record already exists or changed; reload before a new request",
          );
        }
        throw error;
      }
    }
    throw new ConflictException("CRM request not completed");
  }

  async createConfirmed(
    user: AuthenticatedUser,
    businessId: string,
    dto: ConfirmedCustomerCreateDto,
  ) {
    const firstName = dto.firstName.trim(),
      lastName = dto.lastName?.trim() || null;
    const phone = dto.phone ? normalizePhone(dto.phone) : null,
      email = dto.email ? normalizeEmail(dto.email) : null;
    if (!firstName) throw new BadRequestException("Customer name is required");
    const data = { firstName, lastName, phone, email };
    return this.confirmedCreate(
      user,
      businessId,
      dto.requestId,
      "CUSTOMER",
      data,
      async (tx) => {
        const row = await tx.businessCustomer.create({
          data: {
            businessId,
            ...data,
            ...(!phone && !email
              ? {
                  source: "MANUAL_CRM_ONLY",
                  bookingProfile: false,
                  userCustomerId: null,
                }
              : {}),
            marketingConsent: false,
            smsConsent: false,
            emailConsent: false,
          },
          select: { id: true },
        });
        return row.id;
      },
    );
  }

  async addConfirmedNote(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    dto: ConfirmedNoteCreateDto,
  ) {
    const content = dto.content.trim();
    if (!content) throw new BadRequestException("Note content is required");
    return this.confirmedCreate(
      user,
      businessId,
      dto.requestId,
      "NOTE",
      { customerId, content },
      async (tx) => {
        const customer = await tx.businessCustomer.findFirst({
          where: {
            businessId,
            id: customerId,
            archivedAt: null,
            mergedIntoId: null,
          },
          select: { id: true },
        });
        if (!customer) throw new NotFoundException("Active customer not found");
        const note = await tx.customerNote.create({
          data: { businessId, customerId, authorUserId: user.id, content },
          select: { id: true },
        });
        return note.id;
      },
    );
  }

  async create(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateBusinessCustomerDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const data = this.normalized(dto);
    if (dto.preferredStaffId)
      await this.assertPreferredStaff(businessId, dto.preferredStaffId);
    await this.assertContactAvailable(businessId, data.phone, data.email);
    try {
      return await this.prisma.businessCustomer.create({
        data: { businessId, ...data },
      });
    } catch (error) {
      if (this.isUnique(error))
        throw new ConflictException(
          "A customer with this phone or email already exists",
        );
      throw error;
    }
  }

  async list(
    user: AuthenticatedUser,
    businessId: string,
    query: CustomerListQueryDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    const search = query.search?.trim().replace(/[\\%_]/g, "\\$&");
    const phone =
      search && /^[+\d ()-]+$/.test(search)
        ? normalizePhone(search).replace(/^\+/, "")
        : "";
    const nameParts = search?.split(/\s+/) ?? [];
    const nameIds = search
      ? await crmNameMatchIds(
          this.prisma,
          businessId,
          query.search!.trim(),
          query.archived,
        )
      : [];
    const phoneDigits = phone.replace(/\D/g, "");
    const email = search ? normalizeEmail(search) : "";
    const mode = "insensitive" as const;
    const where = {
      businessId,
      archivedAt: query.archived ? { not: null } : null,
      ...(query.preferredStaffId
        ? { preferredStaffId: query.preferredStaffId }
        : {}),
      ...(query.tagId ? { tags: { some: { tagId: query.tagId } } } : {}),
      ...(search
        ? {
            OR: [
              ...(nameIds.length ? [{ id: { in: nameIds } }] : []),
              { firstName: { startsWith: search, mode } },
              { lastName: { startsWith: search, mode } },
              ...(nameParts.length > 1
                ? Array.from({ length: nameParts.length - 1 }, (_, index) => ({
                    firstName: {
                      startsWith: nameParts.slice(0, index + 1).join(" "),
                      mode,
                    },
                    lastName: {
                      startsWith: nameParts.slice(index + 1).join(" "),
                      mode,
                    },
                  }))
                : []),
              { email: { startsWith: email, mode } },
              { alternateEmail: { startsWith: email, mode } },
              {
                bookingProfile: true,
                userCustomer: { user: { email: { startsWith: email, mode } } },
              },
              ...(phone
                ? [
                    { phone: { startsWith: phone } },
                    { phone: { startsWith: `+${phone}` } },
                    ...(phoneDigits.length >= 3
                      ? [
                          { phone: { contains: phoneDigits } },
                          {
                            fullSalonSource: {
                              is: { phoneDigits: { contains: phoneDigits } },
                            },
                          },
                        ]
                      : []),
                  ]
                : []),
            ],
          }
        : {}),
    };
    const skip = (query.page - 1) * query.limit;
    const orderBy =
      query.sort === "name"
        ? [
            { lastName: query.direction },
            { firstName: query.direction },
            { id: "asc" },
          ]
        : [{ createdAt: query.direction }, { id: "asc" }];
    const [items, total] = await Promise.all([
      this.prisma.businessCustomer.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        include: {
          tags: { include: { tag: true } },
          userCustomer: { select: { user: { select: { email: true } } } },
          fullSalonSource: {
            select: {
              rowNumber: true,
              originalPhone: true,
              originalEmail: true,
              fileNo: true,
              contactReview: true,
            },
          },
        },
      }),
      this.prisma.businessCustomer.count({ where }),
    ]);
    return {
      items: items.map(
        (
          item: Prisma.BusinessCustomerGetPayload<{
            include: {
              tags: { include: { tag: true } };
              userCustomer: { select: { user: { select: { email: true } } } };
              fullSalonSource: {
                select: {
                  rowNumber: true;
                  originalPhone: true;
                  originalEmail: true;
                  fileNo: true;
                  contactReview: true;
                };
              };
            };
          }>,
        ) => this.withAccountEmail(item),
      ),
      activityVersion: 1,
      retailActivityVersion: 1,
      page: query.page,
      limit: query.limit,
      total,
      pages: Math.ceil(total / query.limit),
    };
  }

  async detail(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    const customer = await this.prisma.businessCustomer.findUnique({
      where: { businessId_id: { businessId, id: customerId } },
      include: {
        tags: { select: { tag: { select: { id: true, name: true } } } },
        userCustomer: { select: { user: { select: { email: true } } } },
        fullSalonSource: {
          select: {
            rowNumber: true,
            originalPhone: true,
            originalEmail: true,
            fileNo: true,
            contactReview: true,
          },
        },
      },
    });
    if (!customer) throw new NotFoundException("Customer not found");
    const now = new Date();

    const [
      recentAppointments,
      upcomingCount,
      completedCount,
      cancelledCount,
      noShowCount,
      latestCompletion,
      latestLegacyVisit,
      completedValues,
      totalCount,
      nextAppointment,
    ] = await Promise.all([
      this.prisma.appointment.findMany({
        where: { businessId, businessCustomerId: customerId },
        orderBy: { startsAt: "desc" },
        take: 20,
        include: {
          service: true,
          location: true,
          staffMember: {
            select: { id: true, user: { select: { email: true } } },
          },
        },
      }),
      this.prisma.appointment.count({
        where: {
          businessId,
          businessCustomerId: customerId,
          startsAt: { gte: now },
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
        },
      }),
      this.prisma.appointment.count({
        where: {
          businessId,
          businessCustomerId: customerId,
          status: "COMPLETED",
        },
      }),
      this.prisma.appointment.count({
        where: {
          businessId,
          businessCustomerId: customerId,
          status: "CANCELLED",
        },
      }),
      this.prisma.appointment.count({
        where: {
          businessId,
          businessCustomerId: customerId,
          status: "NO_SHOW",
        },
      }),
      this.prisma.appointment.findFirst({
        where: {
          businessId,
          businessCustomerId: customerId,
          status: "COMPLETED",
          completedAt: { not: null },
        },
        orderBy: { completedAt: "desc" },
        select: { completedAt: true },
      }),
      this.prisma.appointment.findFirst({
        where: {
          businessId,
          businessCustomerId: customerId,
          status: "COMPLETED",
          completedAt: null,
        },
        orderBy: { startsAt: "desc" },
        select: { startsAt: true },
      }),
      this.prisma.appointment.groupBy({
        by: ["currency"],
        orderBy: { currency: "asc" },
        where: {
          businessId,
          businessCustomerId: customerId,
          status: "COMPLETED",
        },
        _sum: { price: true },
        _avg: { price: true },
      }),
      this.prisma.appointment.count({
        where: { businessId, businessCustomerId: customerId },
      }),
      this.prisma.appointment.findFirst({
        where: {
          businessId,
          businessCustomerId: customerId,
          startsAt: { gte: now },
          status: { in: ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"] },
        },
        orderBy: { startsAt: "asc" },
        select: { startsAt: true },
      }),
    ]);
    const completionAt = latestCompletion?.completedAt;
    const legacyVisitAt = latestLegacyVisit?.startsAt;
    const lastVisitAt =
      legacyVisitAt && (!completionAt || legacyVisitAt > completionAt)
        ? legacyVisitAt
        : (completionAt ?? null);
    const completedValue =
      completedValues.length === 1 ? completedValues[0] : undefined;
    return {
      customer: this.withAccountEmail(customer),
      summary: {
        upcomingAppointments: upcomingCount,
        totalAppointments: totalCount,
        completedAppointments: completedCount,
        cancelledAppointments: cancelledCount,
        noShowAppointments: noShowCount,
        totalVisits: completedCount,
        lastVisitAt,
        completedAppointmentValue: completedValue?._sum.price ?? null,
        totalSpend: completedValue?._sum.price ?? null,
        averageSpend: completedValue?._avg.price ?? null,
        completedValuesByCurrency: completedValues.map(
          ({
            currency,
            _sum,
            _avg,
          }: {
            currency: string;
            _sum: { price: unknown };
            _avg: { price: unknown };
          }) => ({
            currency,
            completedAppointmentValue: _sum.price,
            averageAppointmentValue: _avg.price,
          }),
        ),
        nextAppointmentAt: nextAppointment?.startsAt ?? null,
      },
      recentAppointments,
    };
  }

  async update(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    dto: UpdateBusinessCustomerDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const current = await this.scopedCustomer(businessId, customerId);
    const data = this.normalized(dto);
    if (dto.preferredStaffId)
      await this.assertPreferredStaff(businessId, dto.preferredStaffId);
    await this.assertContactAvailable(
      businessId,
      data.phone,
      data.email,
      customerId,
    );
    try {
      return await this.prisma.businessCustomer.update({
        where: { id: current.id },
        data: {
          ...data,
          archivedAt:
            dto.archived === undefined
              ? undefined
              : dto.archived
                ? new Date()
                : null,
        },
      });
    } catch (error) {
      if (this.isUnique(error))
        throw new ConflictException(
          "A customer with this phone or email already exists",
        );
      throw error;
    }
  }

  async reviseName(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    dto: RevisionCustomerNameDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const firstName = dto.firstName.trim(),
      lastName = dto.lastName.trim() || null;
    const expected = new Date(dto.expectedUpdatedAt);
    if (
      !firstName ||
      !Number.isFinite(expected.getTime()) ||
      expected.toISOString() !== dto.expectedUpdatedAt
    )
      throw new BadRequestException("Invalid customer name revision");
    const [updated] = await this.prisma.businessCustomer.updateManyAndReturn({
      where: {
        id: customerId,
        businessId,
        updatedAt: expected,
        archivedAt: null,
        mergedIntoId: null,
      },
      data: {
        firstName,
        lastName,
        updatedAt: new Date(Math.max(Date.now(), expected.getTime() + 1)),
      },
      select: {
        id: true,
        businessId: true,
        firstName: true,
        lastName: true,
        updatedAt: true,
      },
    });
    if (!updated)
      throw new ConflictException(
        "Customer unavailable or changed; reload before editing",
      );
    return updated;
  }

  async reviseContact(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    dto: RevisionCustomerContactDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const expected = new Date(dto.expectedUpdatedAt);
    if (
      !Number.isFinite(expected.getTime()) ||
      expected.toISOString() !== dto.expectedUpdatedAt ||
      [dto.phone, dto.email, dto.alternateEmail].some(
        (v) => v !== null && typeof v !== "string",
      )
    )
      throw new BadRequestException("Invalid customer contact revision");
    const phone = dto.phone === null ? null : normalizePhone(dto.phone);
    const email = dto.email === null ? null : normalizeEmail(dto.email);
    const alternateEmail =
      dto.alternateEmail === null ? null : normalizeEmail(dto.alternateEmail);
    if (
      (phone !== null && !/^\+?\d{6,25}$/.test(phone)) ||
      (dto.email !== null && !email) ||
      (dto.alternateEmail !== null && !alternateEmail)
    )
      throw new BadRequestException("Invalid contact");
    const data = { phone, email, alternateEmail };
    try {
      return await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "customer:manage",
            tx,
          );
          const current = await tx.businessCustomer.findFirst({
            where: {
              id: customerId,
              businessId,
              updatedAt: expected,
              archivedAt: null,
              mergedIntoId: null,
            },
            select: {
              phone: true,
              email: true,
              alternateEmail: true,
              marketingConsent: true,
              smsConsent: true,
              emailConsent: true,
              userCustomerId: true,
            },
          });
          if (!current)
            throw new ConflictException(
              "Customer unavailable or changed; reload before editing",
            );
          if (!phone && !email && !alternateEmail && !current.userCustomerId)
            throw new BadRequestException(
              "At least one contact is required for an unlinked customer",
            );
          const changed =
            current.phone !== phone ||
            current.email !== email ||
            current.alternateEmail !== alternateEmail;
          if (!changed) throw new BadRequestException("No contact change");
          // Never silently transfer existing contact-dependent consent to a new destination.
          if (
            current.marketingConsent ||
            current.smsConsent ||
            current.emailConsent
          )
            throw new ConflictException(
              "Active communication consent; review consent before changing contact",
            );
          const [updated] = await tx.businessCustomer.updateManyAndReturn({
            where: {
              id: customerId,
              businessId,
              updatedAt: expected,
              archivedAt: null,
              mergedIntoId: null,
              phone: current.phone,
              email: current.email,
              alternateEmail: current.alternateEmail,
              marketingConsent: false,
              smsConsent: false,
              emailConsent: false,
            },
            data: {
              ...data,
              updatedAt: new Date(Math.max(Date.now(), expected.getTime() + 1)),
            },
            select: {
              id: true,
              businessId: true,
              phone: true,
              email: true,
              alternateEmail: true,
              updatedAt: true,
            },
          });
          if (!updated)
            throw new ConflictException(
              "Customer or consent changed; reload before editing",
            );
          return updated;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (this.isUnique(error))
        throw new ConflictException(
          "A customer with this phone or email already exists",
        );
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2034"
      )
        throw new ConflictException("Customer changed; reload before editing");
      throw error;
    }
  }

  async listNotes(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    await this.scopedCustomer(businessId, customerId);
    return this.prisma.customerNote.findMany({
      where: { businessId, customerId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      include: { author: { select: { id: true, email: true } } },
    });
  }
  async addNote(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    dto: CreateCustomerNoteDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    await this.scopedCustomer(businessId, customerId);
    return this.prisma.customerNote.create({
      data: {
        businessId,
        customerId,
        authorUserId: user.id,
        content: dto.content.trim(),
      },
    });
  }
  async updateNote(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    noteId: string,
    dto: UpdateCustomerNoteDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const [note] = await this.prisma.customerNote.updateManyAndReturn({
      where: { id: noteId, businessId, customerId },
      data: { content: dto.content.trim() },
    });
    if (!note) throw new NotFoundException("Customer note not found");
    return note;
  }

  async reviseNote(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    noteId: string,
    dto: RevisionCustomerNoteDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const content = dto.content.trim();
    const expectedUpdatedAt = new Date(dto.expectedUpdatedAt);
    if (!content || !Number.isFinite(expectedUpdatedAt.getTime()))
      throw new BadRequestException("Invalid note revision");
    const [note] = await this.prisma.customerNote.updateManyAndReturn({
      where: {
        id: noteId,
        businessId,
        customerId,
        updatedAt: expectedUpdatedAt,
        content: dto.expectedContent,
      },
      data: { content },
    });
    if (!note)
      throw new ConflictException(
        "Note unavailable or changed; reload before editing",
      );
    return note;
  }

  async delete(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const customer = await this.scopedCustomer(businessId, customerId);
    return this.prisma.businessCustomer.update({
      where: { id: customer.id },
      data: { archivedAt: new Date() },
    });
  }
  async activity(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    query: CustomerActivityQueryDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    if (query.section === "payments" || query.section === "retail")
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "financial:read",
      );
    if (query.section === "operations")
      await this.permissions.assertBusinessAccess(
        user,
        businessId,
        "appointment:manage",
      );
    await this.scopedCustomer(businessId, customerId);

    const page = new CustomerActivityPage(
      [businessId, customerId, query.section],
      query.limit,
      query.cursor,
    );
    const appointment = { businessId, businessCustomerId: customerId };
    if (query.section === "payments")
      return customerPayments(this.prisma, businessId, customerId, page);
    if (query.section === "retail")
      return customerRetailActivity(this.prisma, businessId, customerId, page);
    if (query.section === "operations") {
      const rows: CustomerOperation[] =
        await this.prisma.appointmentStatusHistory.findMany({
          where: { businessId, appointment, ...page.where("changedAt") },
          orderBy: [{ changedAt: "desc" }, { id: "desc" }],
          take: page.take,
          select: customerOperationSelect,
        });
      return page.result(rows, (row) => row.changedAt);
    }

    const rows: CustomerAppointment[] = await this.prisma.appointment.findMany({
      where: {
        ...appointment,
        ...(query.section === "services" ? { status: "COMPLETED" } : {}),
        ...page.where("startsAt"),
      },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take: page.take,
      select: customerAppointmentSelect,
    });
    return page.result(rows, (row) => row.startsAt);
  }

  async appointment(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    appointmentId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    const row: CustomerAppointment | null =
      await this.prisma.appointment.findFirst({
        where: {
          id: appointmentId,
          businessId,
          businessCustomerId: customerId,
        },
        select: customerAppointmentSelect,
      });
    if (!row) throw new NotFoundException("Customer appointment not found");
    return row;
  }

  async history(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
  ) {
    return this.loadHistory(user, businessId, customerId, 100);
  }

  async historyPage(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    { after, limit = 50 }: CustomerHistoryPageQueryDto,
  ) {
    const rows = await this.loadHistory(
      user,
      businessId,
      customerId,
      limit + 1,
      after,
    );
    const items = rows.slice(0, limit);
    return {
      items,
      nextCursor: rows.length > limit ? items.at(-1)!.id : null,
    };
  }

  private async loadHistory(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    take: number,
    after?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    await this.scopedCustomer(businessId, customerId);
    const scope = { businessId, businessCustomerId: customerId };
    const anchor = after
      ? await this.prisma.appointment.findFirst({
          where: { ...scope, id: after },
          select: { id: true, startsAt: true },
        })
      : null;
    if (after && !anchor)
      throw new NotFoundException("History cursor not found");

    return this.prisma.appointment.findMany({
      where: {
        ...scope,
        ...(anchor
          ? {
              OR: [
                { startsAt: { lt: anchor.startsAt } },
                { startsAt: anchor.startsAt, id: { lt: anchor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ startsAt: "desc" }, { id: "desc" }],
      take,
      include: { service: true, staff: true, location: true },
    });
  }
  async summary(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
  ) {
    const detail = await this.detail(user, businessId, customerId);
    return detail.summary;
  }
  async deleteNote(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    noteId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const { count } = await this.prisma.customerNote.deleteMany({
      where: { id: noteId, businessId, customerId },
    });
    if (!count) throw new NotFoundException("Customer note not found");
  }
  async listTags(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    return this.prisma.customerTag.findMany({
      where: { businessId },
      orderBy: [{ name: "asc" }, { id: "asc" }],
    });
  }
  async createTag(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateCustomerTagDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    try {
      return await this.prisma.customerTag.create({
        data: {
          businessId,
          name: dto.name.trim(),
          slug: dto.slug ?? normalizeSlug(dto.name),
          color: dto.color,
        },
      });
    } catch (error) {
      if (this.isUnique(error))
        throw new ConflictException("Customer tag already exists");
      throw error;
    }
  }
  async updateTag(
    user: AuthenticatedUser,
    businessId: string,
    tagId: string,
    dto: UpdateCustomerTagDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    await this.scopedTag(businessId, tagId);
    return this.prisma.customerTag.update({
      where: { id: tagId },
      data: { ...dto, name: dto.name?.trim() },
    });
  }
  async deleteTag(user: AuthenticatedUser, businessId: string, tagId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    await this.scopedTag(businessId, tagId);
    await this.prisma.customerTag.delete({ where: { id: tagId } });
  }
  async assignTag(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    tagId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    await Promise.all([
      this.scopedCustomer(businessId, customerId),
      this.scopedTag(businessId, tagId),
    ]);
    try {
      return await this.prisma.customerTagAssignment.create({
        data: { businessId, customerId, tagId },
      });
    } catch (error) {
      if (this.isUnique(error))
        throw new ConflictException("Customer tag is already assigned");
      throw error;
    }
  }
  async removeTag(
    user: AuthenticatedUser,
    businessId: string,
    customerId: string,
    tagId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:manage",
    );
    const assignment = await this.prisma.customerTagAssignment.findFirst({
      where: { businessId, customerId, tagId },
    });
    if (!assignment)
      throw new NotFoundException("Customer tag assignment not found");
    await this.prisma.customerTagAssignment.delete({
      where: { customerId_tagId: { customerId, tagId } },
    });
  }

  private withAccountEmail<
    T extends {
      bookingProfile?: boolean;
      userCustomer?: { user: { email: string } } | null;
    },
  >({ bookingProfile, userCustomer, ...profile }: T) {
    return {
      ...profile,
      accountEmail: bookingProfile ? (userCustomer?.user.email ?? null) : null,
    };
  }

  private async scopedCustomer(businessId: string, id: string) {
    const value = await this.prisma.businessCustomer.findFirst({
      where: { id, businessId },
    });
    if (!value) throw new NotFoundException("Customer not found");
    return value;
  }
  private normalized(
    dto: CreateBusinessCustomerDto | UpdateBusinessCustomerDto,
  ) {
    return {
      ...(dto.firstName === undefined
        ? {}
        : { firstName: dto.firstName.trim() }),
      ...(dto.lastName === undefined ? {} : { lastName: dto.lastName.trim() }),
      ...(dto.phone === undefined ? {} : { phone: normalizePhone(dto.phone) }),
      ...(dto.email == null ? {} : { email: normalizeEmail(dto.email) }),
      ...(dto.alternateEmail == null
        ? {}
        : { alternateEmail: normalizeEmail(dto.alternateEmail) }),
      ...(dto.birthDate === undefined
        ? {}
        : { birthDate: new Date(`${dto.birthDate}T00:00:00.000Z`) }),
      ...(dto.gender === undefined ? {} : { gender: dto.gender.trim() }),
      ...(dto.notes === undefined ? {} : { notes: dto.notes.trim() }),
      ...(dto.source === undefined ? {} : { source: dto.source.trim() }),
      ...(dto.preferredStaffId === undefined
        ? {}
        : { preferredStaffId: dto.preferredStaffId }),
      ...(dto.marketingConsent === undefined
        ? {}
        : { marketingConsent: dto.marketingConsent }),
      ...(dto.smsConsent === undefined ? {} : { smsConsent: dto.smsConsent }),
      ...(dto.emailConsent === undefined
        ? {}
        : { emailConsent: dto.emailConsent }),
    };
  }
  private async assertContactAvailable(
    businessId: string,
    phone?: string,
    email?: string,
    excludeId?: string,
  ) {
    if (!phone && !email) return;
    const duplicate = await this.prisma.businessCustomer.findFirst({
      where: {
        businessId,
        id: excludeId ? { not: excludeId } : undefined,
        OR: [...(phone ? [{ phone }] : []), ...(email ? [{ email }] : [])],
      },
      select: { id: true },
    });
    if (duplicate)
      throw new ConflictException(
        "A customer with this phone or email already exists",
      );
  }
  private isUnique(error: unknown) {
    return (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    );
  }
  private async scopedTag(businessId: string, id: string) {
    const tag = await this.prisma.customerTag.findFirst({
      where: { id, businessId },
    });
    if (!tag) throw new NotFoundException("Customer tag not found");
    return tag;
  }
  private async assertPreferredStaff(businessId: string, staffId: string) {
    const staff = await this.prisma.staff.findFirst({
      where: { id: staffId, businessId },
      select: { id: true },
    });
    if (!staff) throw new NotFoundException("Preferred staff not found");
  }
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}
export function normalizePhone(value: string) {
  const trimmed = value.trim();
  const digits = trimmed.replace(/\D/g, "");
  return digits ? `${trimmed.startsWith("+") ? "+" : ""}${digits}` : "";
}
