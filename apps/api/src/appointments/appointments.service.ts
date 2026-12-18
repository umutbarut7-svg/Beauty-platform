/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from "@nestjs/common";
import {
  EXPERT_CONSULTATION_NOTE,
  expertConsultationFields,
} from "@beauty-platform/types";
import { rememberCheckout } from "../checkout-receipts.js";
import { DateTime } from "luxon";
import { createHash } from "node:crypto";
import {
  pricedUnits,
  quantities,
  productRequests,
  serviceExtras,
} from "./booking-basket.js";
import { Prisma } from "@prisma/client";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { PermissionsService } from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import {
  normalizeEmail,
  normalizePhone,
} from "../customers/customers.service.js";
import type {
  CancelAppointmentDto,
  ConfirmedRescheduleDto,
  ConfirmedStaffHoursDto,
  ConfirmedStaffHoursImportDto,
  ConfirmedStaffTimeOffDto,
  ManagerBookingSlotsDto,
  ManagerBookingCreateDto,
  CreateAppointmentDto,
  CreateStaffTimeOffDto,
  ReplaceStaffWorkingHoursDto,
  UpdateAppointmentDto,
  UpdateStaffTimeOffDto,
} from "./appointment.dto.js";
import { crmNameMatchIds } from "../customers/crm-search.js";
import { AvailabilityService } from "./availability.service.js";
import { CategoryEngineService } from "../categories/category-engine.service.js";
import { GlobalizationService } from "../globalization/globalization.service.js";
import {
  canTransitionAppointment,
  BLOCKING_APPOINTMENT_STATUSES,
  type AppointmentStatus,
  timestampForStatus,
} from "./status-transitions.js";

// PostgreSQL returns void from this lock function, which Prisma cannot decode.
const APPOINTMENT_LOCK_SQL = "SELECT pg_advisory_xact_lock(hashtext($1))::text";

// Customer ownership authorizes access to the booking, not private business
// notes or an assigned professional's account email. Copy the receipt so
// redaction never mutates persisted data or an authorized business response.
function customerAppointmentReceipt<
  T extends {
    internalNote?: unknown;
    staffMember?: { id: string } | null;
  },
>(row: T) {
  const restricted: Omit<T, "internalNote" | "staffMember"> & {
    internalNote?: unknown;
    staffMember?: { id: string } | null;
  } = { ...row };
  delete restricted.internalNote;
  if (restricted.staffMember) {
    restricted.staffMember = { id: restricted.staffMember.id };
  }
  return restricted;
}

// The fixed customer request is not an editable staff note or an expert
// approval. Generic business appointment edits cannot create or erase it.
function assertConsultationRequestUnchanged(current: unknown, next: unknown) {
  if (
    next !== undefined &&
    (current === EXPERT_CONSULTATION_NOTE) !==
      (next === EXPERT_CONSULTATION_NOTE)
  )
    throw new ForbiddenException(
      "Customer consultation request cannot be changed through business appointment edits",
    );
}

@Injectable()
export class AppointmentsService {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly availability: AvailabilityService,
    @Optional() private readonly categories?: CategoryEngineService,
    @Optional() private readonly globalization?: GlobalizationService,
  ) {}

  availabilityFor(
    businessId: string,
    serviceId: string,
    staffMemberId: string | undefined,
    date: string,
    locationId?: string,
    additionalServiceIds?: string[],
    serviceQuantities?: string,
  ) {
    return this.availability.calculate({
      ...(additionalServiceIds ? { additionalServiceIds } : {}),
      ...(serviceQuantities ? { serviceQuantities } : {}),
      businessId,
      serviceId,
      staffMemberId,
      date,
      locationId,
      includeQuote: true,
    });
  }

  async list(user: AuthenticatedUser, businessId: string) {
    const scope = await this.actorScope(user, businessId);
    const rows = await this.prisma.appointment.findMany({
      where: { businessId, ...scope },
      include: this.includes(),
      orderBy: { startsAt: "desc" },
      take: 200,
    });
    return scope.customerId !== undefined
      ? rows.map(customerAppointmentReceipt)
      : rows;
  }
  async businessDay(
    user: AuthenticatedUser,
    businessId: string,
    day: string,
    after?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:read",
    );
    const scope = await this.actorScope(user, businessId);
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    if (!business) throw new NotFoundException("Business not found");
    const start = DateTime.fromISO(day, { zone: business.timezone }).startOf(
      "day",
    );
    if (!start.isValid || start.toISODate() !== day)
      throw new BadRequestException("Invalid business day");
    const where = {
      businessId,
      ...scope,
      startsAt: {
        gte: start.toJSDate(),
        lt: start.plus({ days: 1 }).toJSDate(),
      },
    };
    const anchor = after
      ? await this.prisma.appointment.findFirst({
          where: { ...where, id: after },
          select: { id: true, startsAt: true },
        })
      : null;
    if (after && !anchor)
      throw new NotFoundException("Appointment cursor not found");
    const rows = await this.prisma.appointment.findMany({
      where: {
        ...where,
        ...(anchor
          ? {
              OR: [
                { startsAt: { gt: anchor.startsAt } },
                { startsAt: anchor.startsAt, id: { gt: anchor.id } },
              ],
            }
          : {}),
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: 51,
      select: {
        id: true,
        businessId: true,
        businessCustomerId: true,
        status: true,
        startsAt: true,
        endsAt: true,
        updatedAt: true,
        price: true,
        currency: true,
        bookingLabel: true,
        customerNote: true,
        requestedProducts: true,
        service: { select: { name: true } },
        location: { select: { id: true, name: true } },
        staff: { select: { id: true, displayName: true } },
        businessCustomer: { select: { firstName: true, lastName: true } },
      },
    });
    return {
      businessId,
      day,
      timezone: business.timezone,
      items: rows
        .slice(0, 50)
        .map(
          ({
            customerNote,
            ...row
          }: {
            bookingLabel?: string | null;
            id: string;
            customerNote?: string | null;
          }) => ({
            ...row,
            ...expertConsultationFields(customerNote),
            ...(row.bookingLabel
              ? { service: { name: row.bookingLabel } }
              : {}),
          }),
        ),
      nextCursor: rows.length > 50 ? rows[49]!.id : null,
    };
  }
  async get(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    const scope = await this.actorScope(user, businessId);
    const value = await this.prisma.appointment.findFirst({
      where: { id: appointmentId, businessId, ...scope },
      include: this.includes(),
    });
    if (!value) throw new NotFoundException("Appointment not found");
    return scope.customerId !== undefined
      ? customerAppointmentReceipt(value)
      : value;
  }
  private offlineBookingEnabled(businessId: string) {
    return process.env.ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID === businessId;
  }
  async managerCustomers(
    user: AuthenticatedUser,
    businessId: string,
    search?: string,
    customerId?: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:manage",
    );
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
    );
    if (
      !!search === !!customerId ||
      (search && (search.trim().length < 2 || search.length > 100))
    )
      throw new BadRequestException("Invalid customer search");
    const term = search?.trim().replace(/[\\%_]/g, "\\$&") ?? "";
    const nameIds = search
      ? await crmNameMatchIds(this.prisma, businessId, search.trim())
      : [];
    const digits = /^[+\d ()-]+$/.test(term) ? term.replace(/\D/g, "") : "";
    const rows = await this.prisma.businessCustomer.findMany({
      where: {
        businessId,
        archivedAt: null,
        mergedIntoId: null,
        AND: [
          {
            OR: [
              { bookingProfile: true, userCustomerId: { not: null } },
              ...(this.offlineBookingEnabled(businessId)
                ? [
                    {
                      userCustomerId: null,
                      OR: [
                        { phone: { not: null } },
                        { email: { not: null } },
                        {
                          AND: [
                            { firstName: { not: null } },
                            { firstName: { not: "" } },
                          ],
                        },
                      ],
                    },
                  ]
                : []),
            ],
          },
        ],
        ...(customerId
          ? { id: customerId }
          : {
              OR: [
                ...(nameIds.length ? [{ id: { in: nameIds } }] : []),
                ...(digits.length >= 3
                  ? [
                      { phone: { contains: digits } },
                      {
                        fullSalonSource: {
                          is: { phoneDigits: { contains: digits } },
                        },
                      },
                    ]
                  : []),
                { firstName: { startsWith: term, mode: "insensitive" } },
                { lastName: { startsWith: term, mode: "insensitive" } },
                { email: { startsWith: term, mode: "insensitive" } },
                { phone: { startsWith: term } },
                {
                  userCustomer: {
                    user: { email: { startsWith: term, mode: "insensitive" } },
                  },
                },
              ],
            }),
      },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      take: customerId ? 1 : 51,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
        fullSalonSource: { select: { rowNumber: true } },
        userCustomer: { select: { user: { select: { email: true } } } },
      },
    });
    return {
      businessId,
      limited: rows.length > 50,
      items: rows.slice(0, 50).map(
        ({
          userCustomer,
          ...row
        }: Prisma.BusinessCustomerGetPayload<{
          select: {
            id: true;
            firstName: true;
            lastName: true;
            phone: true;
            email: true;
            fullSalonSource: { select: { rowNumber: true } };
            userCustomer: { select: { user: { select: { email: true } } } };
          };
        }>) => ({
          ...row,
          accountEmail: userCustomer?.user.email ?? null,
          accountKind: userCustomer ? "LINKED" : "CRM_ONLY",
        }),
      ),
    };
  }
  async managerOptions(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:manage",
    );
    const rows: Prisma.StaffProfileServiceGetPayload<{
      select: {
        staffId: true;
        serviceId: true;
        service: { select: { name: true } };
        staff: {
          select: {
            displayName: true;
            locations: {
              select: {
                locationId: true;
                location: { select: { name: true } };
              };
            };
          };
        };
      };
    }>[] = await this.prisma.staffProfileService.findMany({
      where: {
        businessId,
        isActive: true,
        service: { isActive: true, isBookable: true },
        staff: { isActive: true, acceptsBookings: true },
      },
      orderBy: [{ staffId: "asc" }, { serviceId: "asc" }],
      take: 201,
      select: {
        staffId: true,
        serviceId: true,
        service: { select: { name: true } },
        staff: {
          select: {
            displayName: true,
            locations: {
              where: { businessId, location: { isActive: true } },
              orderBy: { locationId: "asc" },
              take: 51,
              select: {
                locationId: true,
                location: { select: { name: true } },
              },
            },
          },
        },
      },
    });
    if (rows.length > 200 || rows.some((r) => r.staff.locations.length > 50))
      throw new ConflictException("Booking catalogue exceeds selection limit");
    return {
      businessId,
      items: rows
        .map((r) => ({
          staffId: r.staffId,
          staffName: r.staff.displayName,
          serviceId: r.serviceId,
          serviceName: r.service.name,
          locations: r.staff.locations.map((l) => ({
            id: l.locationId,
            name: l.location.name,
          })),
        }))
        .filter((r) => r.locations.length),
    };
  }
  private async managerProfile(
    user: AuthenticatedUser,
    businessId: string,
    id: string,
    db: PrismaService,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:manage",
      db,
    );
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "customer:read",
      db,
    );
    const profile = await db.businessCustomer.findFirst({
      where: {
        id,
        businessId,
        archivedAt: null,
        mergedIntoId: null,
        OR: [
          { bookingProfile: true, userCustomerId: { not: null } },
          ...(this.offlineBookingEnabled(businessId)
            ? [
                {
                  userCustomerId: null,
                  OR: [
                    { phone: { not: null } },
                    { email: { not: null } },
                    {
                      AND: [
                        { firstName: { not: null } },
                        { firstName: { not: "" } },
                      ],
                    },
                  ],
                },
              ]
            : []),
        ],
      },
      select: { id: true, userCustomerId: true },
    });
    if (
      !profile ||
      (!profile.userCustomerId && !this.offlineBookingEnabled(businessId))
    )
      throw new NotFoundException("Linked active customer not found");
    return {
      id: profile.id as string,
      customerId: (profile.userCustomerId ?? null) as string | null,
    };
  }
  private assertManagerAccountKind(
    profile: { customerId: string | null },
    expected?: "LINKED" | "CRM_ONLY",
  ) {
    if (
      (profile.customerId === null ? "CRM_ONLY" : "LINKED") !==
      (expected ?? "LINKED")
    )
      throw new ConflictException("Customer linkage changed; review again");
  }
  async managerSlots(
    user: AuthenticatedUser,
    businessId: string,
    dto: ManagerBookingSlotsDto,
  ) {
    const profile = await this.managerProfile(
      user,
      businessId,
      dto.businessCustomerId,
      this.prisma,
    );
    this.assertManagerAccountKind(profile, dto.accountKind);
    const assignment = await this.prisma.staffProfileService.findFirst({
      where: {
        businessId,
        staffId: dto.staffMemberId,
        serviceId: dto.serviceId,
        isActive: true,
        service: { isActive: true, isBookable: true },
        staff: { isActive: true, acceptsBookings: true },
      },
      include: { service: true },
    });
    if (!assignment)
      throw new NotFoundException("Bookable assignment not found");
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    if (!business) throw new NotFoundException("Business not found");
    const slots = await this.availability.calculate({
      businessId,
      staffMemberId: dto.staffMemberId,
      serviceId: dto.serviceId,
      locationId: dto.locationId,
      date: dto.date,
    });
    return {
      businessId,
      businessCustomerId: dto.businessCustomerId,
      staffMemberId: dto.staffMemberId,
      serviceId: dto.serviceId,
      locationId: dto.locationId,
      date: dto.date,
      accountKind: profile.customerId === null ? "CRM_ONLY" : "LINKED",
      timezone: business.timezone,
      price: (assignment.customPrice ?? assignment.service.price).toFixed(2),
      currency: assignment.service.currency,
      slots: slots
        .filter(
          (s) =>
            s.staffId === dto.staffMemberId &&
            Date.parse(s.startsAt) > Date.now(),
        )
        .map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })),
    };
  }
  async managerCreate(
    user: AuthenticatedUser,
    businessId: string,
    dto: ManagerBookingCreateDto,
  ) {
    if (
      dto.customerAgreed !== true ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        dto.requestId,
      )
    )
      throw new BadRequestException(
        "Customer agreement and request ID required",
      );
    const profile = await this.managerProfile(
      user,
      businessId,
      dto.businessCustomerId,
      this.prisma,
    );
    this.assertManagerAccountKind(profile, dto.accountKind);
    const result = await this.create(
      user,
      businessId,
      {
        customerId: profile.customerId ?? undefined,
        staffMemberId: dto.staffMemberId,
        serviceId: dto.serviceId,
        locationId: dto.locationId,
        startsAt: dto.startsAt,
      },
      undefined,
      dto,
    );
    return {
      businessId,
      businessCustomerId: dto.businessCustomerId,
      requestId: dto.requestId,
      id: result.id,
    };
  }

  async create(
    user: AuthenticatedUser,
    businessId: string,
    dto: CreateAppointmentDto,
    publicBooking?: {
      basketQuote?: CreateAppointmentDto["confirmedQuote"];
      prepare(database: PrismaService): Promise<string | null>;
      complete(database: PrismaService, appointmentId: string): Promise<void>;
    },
    managerBooking?: ManagerBookingCreateDto,
  ) {
    const actor = await this.actor(user, businessId);
    if (actor.membership?.role === "STAFF")
      throw new ForbiddenException("Staff cannot create customer appointments");
    if (managerBooking && (!actor.manages || publicBooking || dto.bookForSelf))
      throw new ForbiddenException("Manager booking access denied");
    if (
      dto.checkoutRequestId !== undefined &&
      (user.role !== "CUSTOMER" ||
        !dto.bookForSelf ||
        !dto.confirmedQuote ||
        publicBooking ||
        managerBooking)
    )
      throw new BadRequestException("Direct customer checkout required");
    const extras = dto.additionalServiceIds ?? [];
    const counts = quantities(dto.serviceQuantities, extras.length + 1);
    const multiplied = counts.some((n) => n !== 1);
    const checkedQuote = dto.confirmedQuote ?? publicBooking?.basketQuote;
    if (multiplied && !checkedQuote)
      throw new BadRequestException("Confirm the quantity quote first");
    if ((extras.length || dto.requestedProducts?.length) && !checkedQuote)
      throw new BadRequestException("Confirm the basket quote first");
    if (publicBooking && !dto.bookForSelf)
      throw new ForbiddenException("Shared booking requires self-booking");
    if (
      dto.confirmedQuote &&
      (!dto.bookForSelf || publicBooking || managerBooking)
    )
      throw new BadRequestException(
        "Customer quotes require direct self-booking",
      );
    const customerId =
      managerBooking?.accountKind === "CRM_ONLY"
        ? null
        : dto.bookForSelf
          ? actor.customer?.id
          : actor.manages
            ? dto.customerId
            : actor.customer?.id;
    if (
      !customerId &&
      !(
        managerBooking?.accountKind === "CRM_ONLY" &&
        this.offlineBookingEnabled(businessId)
      )
    )
      throw new BadRequestException("A customer is required");
    if (
      (!actor.manages || dto.bookForSelf) &&
      dto.customerId &&
      dto.customerId !== actor.customer?.id
    )
      throw new ForbiddenException("Customers can only book for themselves");
    if (
      dto.customerNote === EXPERT_CONSULTATION_NOTE &&
      (managerBooking ||
        !actor.customer ||
        customerId !== actor.customer.id ||
        (actor.manages && !dto.bookForSelf))
    )
      throw new ForbiddenException(
        "Only the customer may request expert consultation",
      );
    if (customerId) {
      const customer = await this.prisma.customer.findUnique({
        where: { id: customerId },
        select: { id: true },
      });
      if (!customer) throw new NotFoundException("Customer not found");
    }
    if (!managerBooking && customerId && customerId !== actor.customer?.id) {
      const existing = await this.prisma.appointment.findFirst({
        where: { businessId, customerId },
        select: { id: true },
      });
      if (!existing)
        throw new NotFoundException("Customer not found in this business");
    }
    const requestedStart = DateTime.fromISO(dto.startsAt, { setZone: true });
    if (
      !requestedStart.isValid ||
      (!managerBooking && requestedStart.toUTC() <= DateTime.utc())
    )
      throw new BadRequestException(
        "Appointment start must be a valid future instant",
      );

    const book = () =>
      this.prisma.$transaction(
        async (tx: PrismaService) => {
          await tx.$queryRawUnsafe(
            APPOINTMENT_LOCK_SQL,
            `${businessId}:${dto.staffMemberId}`,
          );
          const managerKey = managerBooking
            ? "booking:" + managerBooking.requestId
            : undefined;
          const managerHash = managerBooking
            ? createHash("sha256")
                .update(
                  JSON.stringify([
                    managerBooking.businessCustomerId,
                    dto.staffMemberId,
                    dto.serviceId,
                    dto.locationId,
                    dto.startsAt,
                    managerBooking.endsAt,
                    managerBooking.price,
                    managerBooking.currency,
                    managerBooking.customerAgreed,
                    ...(managerBooking.accountKind === "CRM_ONLY"
                      ? ["CRM_ONLY"]
                      : []),
                  ]),
                )
                .digest("hex")
            : undefined;
          if (managerBooking && managerKey && managerHash) {
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:booking:${managerKey}`,
            );
            const profile = await this.managerProfile(
              user,
              businessId,
              managerBooking.businessCustomerId,
              tx,
            );
            this.assertManagerAccountKind(profile, managerBooking.accountKind);
            if (profile.customerId !== customerId)
              throw new ConflictException("Customer linkage changed");
            const prior = await tx.crmCreateReceipt.findUnique({
              where: { businessId_key: { businessId, key: managerKey } },
            });
            if (prior) {
              if (
                prior.actorId !== user.id ||
                prior.operation !== "APPOINTMENT" ||
                prior.requestHash !== managerHash
              )
                throw new ConflictException(
                  "Booking request ID reused with different input",
                );
              const replay = await tx.appointment.findFirst({
                where: {
                  id: prior.resultId,
                  businessId,
                  customerId,
                  businessCustomerId: profile.id,
                },
                include: this.includes(),
              });
              if (!replay)
                throw new ConflictException("Booking receipt requires review");
              return replay;
            }
            if (requestedStart.toUTC() <= DateTime.utc())
              throw new BadRequestException(
                "Appointment must be in the future",
              );
          }
          // Bind quote/replay and appointment to the same transaction.
          const replayId = await publicBooking?.prepare(tx);
          if (replayId) {
            const replay = await tx.appointment.findFirst({
              where: { id: replayId, businessId, customerId },
              include: this.includes(),
            });
            if (!replay)
              throw new ConflictException("Booking replay is unavailable");
            return replay;
          }
          const business = await tx.business.findUnique({
            where: { id: businessId },
            select: { timezone: true, isPublic: true },
          });
          if (!business) throw new NotFoundException("Business not found");
          if (checkedQuote && !business.isPublic)
            throw new ConflictException(
              "The selected offer is no longer public",
            );
          const globalizationContext =
            await this.globalization?.resolveForBookingIfConfigured(
              businessId,
              requestedStart.toUTC().toJSDate(),
              {
                timezone: dto.bookingTimezone ?? business.timezone,
              },
            );
          if (dto.customerTimezone && this.globalization)
            this.globalization.validateTimezone(dto.customerTimezone);
          const date = requestedStart
            .setZone(business.timezone)
            .toFormat("yyyy-MM-dd");
          const slots = await this.availability.calculate(
            {
              businessId,
              serviceId: dto.serviceId,
              ...(extras.length ? { additionalServiceIds: extras } : {}),
              ...(multiplied
                ? { serviceQuantities: dto.serviceQuantities }
                : {}),
              staffMemberId: dto.staffMemberId,
              locationId: dto.locationId,
              date,
            },
            tx,
          );
          const slot = slots.find(
            (candidate) =>
              DateTime.fromISO(candidate.startsAt).toMillis() ===
              requestedStart.toUTC().toMillis(),
          );
          if (!slot)
            throw new ConflictException(
              "Requested appointment slot is unavailable",
            );
          if (!slot.staffId)
            throw new ConflictException("Staff is unavailable for booking");
          await this.categories?.validateBooking(
            businessId,
            dto.serviceId,
            slot.staffId,
            dto.categoryAttributes ?? {},
          );
          const staff = await tx.staff.findFirst({
            where: { id: slot.staffId, businessId },
            select: { id: true, userId: true },
          });
          if (!staff)
            throw new ConflictException("Staff is unavailable for booking");
          const member = staff.userId
            ? await tx.businessMember.findUnique({
                where: {
                  userId_businessId: { userId: staff.userId, businessId },
                },
                select: { id: true },
              })
            : null;
          const profileAssignment = await tx.staffProfileService.findFirst({
            where: {
              businessId,
              staffId: staff.id,
              serviceId: dto.serviceId,
              isActive: true,
            },
            include: { service: true },
          });
          const assignment =
            profileAssignment ??
            (member
              ? await tx.staffService.findFirst({
                  where: {
                    businessId,
                    businessMemberId: member.id,
                    serviceId: dto.serviceId,
                    isActive: true,
                  },
                  include: { service: true },
                })
              : null);
          if (!assignment)
            throw new ConflictException(
              "Staff service assignment is unavailable",
            );
          for (const id of extras)
            await this.categories?.validateBooking(
              businessId,
              id,
              slot.staffId,
              {},
            );
          const add = extras.length
            ? await serviceExtras(
                tx,
                businessId,
                slot.staffId,
                dto.serviceId,
                extras,
                assignment.service.currency,
                counts,
              )
            : null;
          const basePrice = assignment.customPrice ?? assignment.service.price;
          const primary = pricedUnits(
            basePrice,
            assignment.service.measure,
            counts[0]!,
          );
          const price = add ? add.amount.plus(primary) : primary;
          if ((add || multiplied) && price.gt("9999999999.99"))
            throw new BadRequestException("Booking total out of range");
          const basket =
            add || multiplied
              ? {
                  additionalServiceIds: extras,
                  bookedServiceLines: [
                    {
                      serviceId: dto.serviceId,
                      name: assignment.service.name,
                      price: basePrice.toFixed(2),
                      ...(multiplied ? { quantity: counts[0]! } : {}),
                    },
                    ...extras.map((serviceId, i) => ({
                      serviceId,
                      name: add!.names[i]!,
                      ...(multiplied ? { quantity: counts[i + 1]! } : {}),
                      price: add!.prices[i]!,
                    })),
                  ],
                  bookingLabel: [assignment.service.name, ...(add?.names ?? [])]
                    .map((name, i) =>
                      counts[i] === 1 ? name : name + " × " + counts[i],
                    )
                    .join(" + "),
                }
              : {};
          const requested = dto.requestedProducts?.length
            ? await productRequests(
                tx,
                businessId,
                assignment.service.currency,
                dto.requestedProducts,
              )
            : undefined;
          if (
            checkedQuote &&
            (slot.staffId !== dto.staffMemberId ||
              Date.parse(slot.endsAt) !== Date.parse(checkedQuote.endsAt) ||
              !new Prisma.Decimal(price).equals(checkedQuote.price) ||
              assignment.service.currency !== checkedQuote.currency)
          )
            throw new ConflictException(
              "Booking price or duration changed; review again",
            );
          if (managerBooking) {
            if (
              !profileAssignment ||
              slot.staffId !== dto.staffMemberId ||
              Date.parse(slot.endsAt) !== Date.parse(managerBooking.endsAt) ||
              !price.equals(new Prisma.Decimal(managerBooking.price)) ||
              assignment.service.currency !== managerBooking.currency
            )
              throw new ConflictException(
                "Booking price or duration changed; review again",
              );
          }
          if (!managerBooking && !customerId)
            throw new BadRequestException("A customer is required");
          const businessCustomerId =
            managerBooking?.businessCustomerId ??
            (await this.bookingProfile(
              tx,
              businessId,
              customerId!,
              dto.customerProfile,
            ));
          const created = await tx.appointment.create({
            data: {
              businessId,
              customerId,
              businessCustomerId,
              ...basket,
              ...(requested ? { requestedProducts: requested } : {}),
              staffId: staff.id,
              staffMemberId: member?.id,
              serviceId: dto.serviceId,
              locationId: dto.locationId,
              startsAt: new Date(slot.startsAt),
              endsAt: new Date(slot.endsAt),
              status: "PENDING",
              customerNote: dto.customerNote,
              internalNote:
                actor.manages && !dto.bookForSelf
                  ? dto.internalNote
                  : undefined,
              price,
              currency: assignment.service.currency,
            },
            include: this.includes(),
          });
          if (globalizationContext)
            await tx.appointment.update({
              where: { id: created.id },
              data: {
                marketConfigurationId:
                  globalizationContext.marketConfigurationId,
                bookingTimezone: globalizationContext.timezone,
                customerTimezone: dto.customerTimezone ?? null,
              },
            });
          await tx.appointmentStatusHistory.create({
            data: {
              businessId,
              appointmentId: created.id,
              fromStatus: null,
              toStatus: "PENDING",
              changedById: user.id,
            },
          });
          if (managerBooking && managerKey && managerHash) {
            await tx.crmCreateReceipt.create({
              data: {
                businessId,
                key: managerKey,
                actorId: user.id,
                operation: "APPOINTMENT",
                requestHash: managerHash,
                resultId: created.id,
              },
            });
            await tx.auditLog.create({
              data: {
                businessId,
                actorId: user.id,
                actorType: "USER",
                action: "APPOINTMENT_MANAGER_CREATE",
                resourceType: "Appointment",
                resourceId: created.id,
                result: "SUCCEEDED",
                metadata: {
                  customerAgreementDeclared: true,
                  requestId: managerBooking.requestId,
                  accountKind: customerId === null ? "CRM_ONLY" : "LINKED",
                },
              },
            });
          }
          if (dto.checkoutRequestId)
            await rememberCheckout(
              tx,
              user,
              businessId,
              "booking",
              dto.checkoutRequestId,
              created.id,
            );
          await publicBooking?.complete(tx, created.id);
          return created;
        },
        { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 },
      );
    for (let attempt = 0; ; attempt++) {
      try {
        const created = await book();
        return !actor.manages || dto.bookForSelf
          ? customerAppointmentReceipt(created)
          : created;
      } catch (error) {
        const prismaError = error as {
          code?: string;
          meta?: { target?: unknown };
        };
        const identityRace =
          prismaError?.code === "P2002" &&
          /userCustomerId|BusinessCustomer_booking_profile_key/.test(
            String(prismaError.meta?.target),
          );
        // P2034 is a rolled-back transaction, not an ambiguous commit.
        // Reacquire both locks and revalidate the persisted key, quote and slot.
        if (
          attempt < 2 &&
          ((!publicBooking && identityRace) || prismaError?.code === "P2034")
        ) {
          // Space out confirmed rollbacks so competing writes can finish.
          if (prismaError?.code === "P2034") {
            const delay = 50 * (attempt + 1) + Math.floor(Math.random() * 25);
            await new Promise<void>((resolve) => setTimeout(resolve, delay));
          }
          continue;
        }
        // Contention can affect rows unrelated to the selected slot.
        // Keep the conflict status, but never claim another booking exists.
        if (prismaError?.code === "P2034")
          throw new ConflictException({
            statusCode: 409,
            error: "Conflict",
            code: "BOOKING_TRANSACTION_CONFLICT",
            message: "Booking could not be confirmed. Refresh availability.",
          });
        if (identityRace)
          throw new ConflictException(
            "Customer profile was created concurrently",
          );
        if (prismaError?.code === "P2002")
          throw new ConflictException(
            "Customer contact already exists in this business",
          );
        if (this.isOverlapError(error))
          throw new ConflictException(
            "Requested appointment slot was booked concurrently",
          );
        throw error;
      }
    }
  }
  private async bookingProfile(
    tx: PrismaService,
    businessId: string,
    customerId: string,
    input: CreateAppointmentDto["customerProfile"],
  ): Promise<string> {
    const existing = await tx.businessCustomer.findFirst({
      where: { businessId, userCustomerId: customerId, bookingProfile: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        phone: true,
        email: true,
      },
    });
    const firstName = input?.firstName.trim() || undefined;
    const lastName = input?.lastName.trim() || undefined;
    const phone = input?.phone
      ? normalizePhone(input.phone) || undefined
      : undefined;
    const email = input?.email ? normalizeEmail(input.email) : undefined;
    if (input?.preferredStaffId) {
      const staff = await tx.staff.findFirst({
        where: { id: input.preferredStaffId, businessId },
        select: { id: true },
      });
      if (!staff) throw new NotFoundException("Preferred staff not found");
    }
    if (existing) {
      // Booking data can fill blanks in its own profile. It cannot take over
      // another profile or overwrite contact data and consent managed in CRM.
      const data = {
        firstName: existing.firstName ? undefined : firstName,
        lastName: existing.lastName ? undefined : lastName,
        phone: existing.phone ? undefined : phone,
        email: existing.email ? undefined : email,
      };
      if (Object.values(data).some((value) => value !== undefined)) {
        await tx.businessCustomer.update({
          where: { businessId_id: { businessId, id: existing.id } },
          data,
        });
      }
      return existing.id;
    }
    const created = await tx.businessCustomer.create({
      data: {
        businessId,
        userCustomerId: customerId,
        bookingProfile: true,
        firstName,
        lastName,
        phone,
        email,
        preferredStaffId: input?.preferredStaffId,
        birthDate: input?.birthDate
          ? new Date(`${input.birthDate}T00:00:00.000Z`)
          : undefined,
        gender: input?.gender?.trim(),
        notes: input?.notes?.trim(),
        source: input?.source?.trim() || "BOOKING",
        marketingConsent: input?.marketingConsent ?? false,
        smsConsent: input?.smsConsent ?? false,
        emailConsent: input?.emailConsent ?? false,
      },
      select: { id: true },
    });
    return created.id;
  }

  async update(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: UpdateAppointmentDto,
  ) {
    const reschedules = Boolean(
      dto.startsAt || dto.staffMemberId || dto.serviceId || dto.locationId,
    );
    if (dto.status) {
      if (reschedules || dto.customerNote || dto.internalNote)
        throw new BadRequestException(
          "Status transitions cannot be combined with appointment edits",
        );
      return this.changeStatus(user, businessId, appointmentId, dto.status);
    }
    const actor = await this.actor(user, businessId);
    if (!actor.manages && actor.membership?.role !== "STAFF")
      throw new ForbiddenException("Appointment management denied");
    const appointment = await this.scopedAppointment(businessId, appointmentId);
    if (!actor.manages && appointment.staffMemberId !== actor.membership?.id)
      throw new ForbiddenException(
        "Staff can only update their own appointments",
      );
    if (
      reschedules &&
      (appointment.additionalServiceIds?.length ||
        appointment.bookedServiceLines ||
        appointment.requestedProducts)
    )
      throw new ConflictException(
        "Use confirmed rescheduling for basket appointments",
      );
    assertConsultationRequestUnchanged(
      appointment.customerNote,
      dto.customerNote,
    );
    if (!reschedules)
      return this.prisma.appointment.update({
        where: {
          id: appointmentId,
          businessId,
          ...(actor.manages ? {} : { staffMemberId: actor.membership?.id }),
        },
        data: dto,
        include: this.includes(),
      });
    if (["COMPLETED", "CANCELLED", "NO_SHOW"].includes(appointment.status))
      throw new ConflictException(
        "Terminal appointments cannot be rescheduled",
      );

    const staffMemberId =
      dto.staffMemberId ?? appointment.staffId ?? appointment.staffMemberId;
    const serviceId = dto.serviceId ?? appointment.serviceId;
    const locationId = dto.locationId ?? appointment.locationId;
    if (!staffMemberId || !locationId)
      throw new BadRequestException("Staff member and location are required");
    const requestedStart = DateTime.fromISO(
      dto.startsAt ?? appointment.startsAt.toISOString(),
      { setZone: true },
    );
    if (!requestedStart.isValid || requestedStart.toUTC() <= DateTime.utc())
      throw new BadRequestException(
        "Appointment start must be a future instant",
      );

    try {
      return await this.retryAppointmentTransaction(async (attempt) =>
        this.prisma.$transaction(
          async (tx: PrismaService) => {
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:appointment:${appointmentId}`,
            );
            const lockIds = [
              appointment.staffId ?? appointment.staffMemberId,
              staffMemberId,
            ]
              .filter((value): value is string => Boolean(value))
              .sort();
            for (const id of new Set(lockIds))
              await tx.$queryRawUnsafe(
                APPOINTMENT_LOCK_SQL,
                `${businessId}:${id}`,
              );
            const current = await tx.appointment.findFirst({
              where: { id: appointmentId, businessId },
            });
            if (!current) throw new NotFoundException("Appointment not found");
            if (
              current.updatedAt?.getTime() !== appointment.updatedAt?.getTime()
            )
              throw new ConflictException(
                "Appointment changed; reload before confirming",
              );
            const access =
              attempt === 0 ? actor : await this.actor(user, businessId, tx);
            if (
              !access.manages &&
              (access.membership?.role !== "STAFF" ||
                current.staffMemberId !== access.membership.id)
            )
              throw new ForbiddenException(
                "Staff can only update their own appointments",
              );
            assertConsultationRequestUnchanged(
              current.customerNote,
              dto.customerNote,
            );
            if (["COMPLETED", "CANCELLED", "NO_SHOW"].includes(current.status))
              throw new ConflictException(
                "Terminal appointments cannot be rescheduled",
              );
            const business = await tx.business.findUnique({
              where: { id: businessId },
              select: { timezone: true },
            });
            if (!business) throw new NotFoundException("Business not found");
            const slots = await this.availability.calculate(
              {
                businessId,
                serviceId,
                staffMemberId,
                locationId,
                excludeAppointmentId: appointmentId,
                date: requestedStart
                  .setZone(business.timezone)
                  .toFormat("yyyy-MM-dd"),
              },
              tx,
            );
            const slot = slots.find(
              (candidate) =>
                DateTime.fromISO(candidate.startsAt).toMillis() ===
                requestedStart.toUTC().toMillis(),
            );
            if (!slot)
              throw new ConflictException(
                "Requested reschedule slot is unavailable",
              );
            const resolvedStaff = await tx.staff.findFirst({
              where: { id: slot.staffId, businessId },
              select: { id: true, userId: true },
            });
            if (!resolvedStaff)
              throw new ConflictException("Staff is unavailable for booking");
            const resolvedMember = resolvedStaff.userId
              ? await tx.businessMember.findUnique({
                  where: {
                    userId_businessId: {
                      userId: resolvedStaff.userId,
                      businessId,
                    },
                  },
                  select: { id: true },
                })
              : null;
            const profileAssignment = await tx.staffProfileService.findFirst({
              where: {
                businessId,
                staffId: resolvedStaff.id,
                serviceId,
                isActive: true,
              },
              include: { service: true },
            });
            const assignment =
              profileAssignment ??
              (resolvedMember
                ? await tx.staffService.findFirst({
                    where: {
                      businessId,
                      businessMemberId: resolvedMember.id,
                      serviceId,
                      isActive: true,
                    },
                    include: { service: true },
                  })
                : null);
            if (!assignment)
              throw new ConflictException(
                "Staff service assignment is unavailable",
              );
            return tx.appointment.update({
              where: { id: appointmentId },
              data: {
                staffId: resolvedStaff.id,
                staffMemberId: resolvedMember?.id ?? null,
                serviceId,
                locationId,
                startsAt: new Date(slot.startsAt),
                endsAt: new Date(slot.endsAt),
                price: assignment.customPrice ?? assignment.service.price,
                currency: assignment.service.currency,
                customerNote: dto.customerNote,
                internalNote: dto.internalNote,
              },
              include: this.includes(),
            });
          },
          { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 },
        ),
      );
    } catch (error) {
      if (this.isOverlapError(error))
        throw new ConflictException(
          "Requested reschedule slot was booked concurrently",
        );
      throw error;
    }
  }
  private async rescheduleContext(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    db: PrismaService,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "appointment:manage",
      db,
    );
    const row = await db.appointment.findFirst({
      where: { businessId, id: appointmentId },
      include: { ticket: { select: { id: true } } },
    });
    if (!row) throw new NotFoundException("Appointment not found");
    if (
      (row.status !== "PENDING" && row.status !== "CONFIRMED") ||
      !row.staffId ||
      !row.locationId ||
      row.ticket ||
      row.startsAt.getTime() <= Date.now()
    )
      throw new ConflictException(
        "Appointment cannot be moved with this workflow",
      );
    const outstanding = await db.notification.count({
      where: {
        businessId,
        appointmentId,
        status: { in: ["PENDING", "SCHEDULED", "PROCESSING"] },
      },
    });
    if (outstanding)
      throw new ConflictException(
        "Outstanding appointment notifications require review",
      );
    const business = await db.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    if (!business) throw new NotFoundException("Business not found");
    return {
      row,
      timezone: business.timezone,
      staffId: row.staffId,
      locationId: row.locationId,
    };
  }

  async rescheduleSlots(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    day: string,
  ) {
    const { row, timezone, staffId, locationId } = await this.rescheduleContext(
      user,
      businessId,
      appointmentId,
      this.prisma,
    );
    const slots = await this.availability.calculate({
      businessId,
      staffMemberId: staffId,
      locationId,
      serviceId: row.serviceId,
      ...(row.additionalServiceIds?.length
        ? { additionalServiceIds: row.additionalServiceIds }
        : {}),
      date: day,
      excludeAppointmentId: appointmentId,
    });
    const duration = row.endsAt.getTime() - row.startsAt.getTime();
    return {
      businessId,
      appointmentId,
      day,
      timezone,
      expectedUpdatedAt: row.updatedAt.toISOString(),
      expectedStatus: row.status,
      slots: slots
        .filter(
          (s) =>
            s.staffId === staffId &&
            Date.parse(s.startsAt) > Date.now() &&
            Date.parse(s.startsAt) !== row.startsAt.getTime() &&
            Date.parse(s.endsAt) - Date.parse(s.startsAt) === duration,
        )
        .map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })),
    };
  }

  async rescheduleConfirmed(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: ConfirmedRescheduleDto,
  ) {
    if (
      dto.customerAgreed !== true ||
      !["PENDING", "CONFIRMED"].includes(dto.expectedStatus)
    )
      throw new BadRequestException("Customer agreement is required");
    const start = DateTime.fromISO(dto.startsAt, { setZone: true }),
      end = DateTime.fromISO(dto.endsAt, { setZone: true });
    if (
      !start.isValid ||
      !end.isValid ||
      start.toMillis() <= Date.now() ||
      end.toMillis() <= start.toMillis()
    )
      throw new BadRequestException("Invalid reschedule time");
    try {
      return await this.retryAppointmentTransaction(async () =>
        this.prisma.$transaction(
          async (tx: PrismaService) => {
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:appointment:${appointmentId}`,
            );
            const { row, timezone, staffId, locationId } =
              await this.rescheduleContext(user, businessId, appointmentId, tx);
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:${staffId}`,
            );
            if (
              row.updatedAt.toISOString() !== dto.expectedUpdatedAt ||
              row.status !== dto.expectedStatus
            )
              throw new ConflictException(
                "Appointment changed; reload before confirming",
              );
            if (
              start.toMillis() === row.startsAt.getTime() ||
              end.toMillis() - start.toMillis() !==
                row.endsAt.getTime() - row.startsAt.getTime()
            )
              throw new ConflictException(
                "Appointment duration or time mismatch",
              );
            const slots = await this.availability.calculate(
              {
                businessId,
                staffMemberId: staffId,
                locationId,
                serviceId: row.serviceId,
                ...(row.additionalServiceIds?.length
                  ? { additionalServiceIds: row.additionalServiceIds }
                  : {}),
                date: start.setZone(timezone).toFormat("yyyy-MM-dd"),
                excludeAppointmentId: appointmentId,
              },
              tx,
            );
            if (
              !slots.some(
                (s) =>
                  s.staffId === staffId &&
                  Date.parse(s.startsAt) === start.toMillis() &&
                  Date.parse(s.endsAt) === end.toMillis(),
              )
            )
              throw new ConflictException(
                "Requested reschedule slot is unavailable",
              );
            const [updated] = await tx.appointment.updateManyAndReturn({
              where: {
                id: appointmentId,
                businessId,
                status: dto.expectedStatus,
                updatedAt: row.updatedAt,
              },
              data: {
                startsAt: start.toJSDate(),
                endsAt: end.toJSDate(),
                updatedAt: new Date(
                  Math.max(Date.now(), row.updatedAt.getTime() + 1),
                ),
              },
              select: {
                id: true,
                businessId: true,
                status: true,
                startsAt: true,
                endsAt: true,
                updatedAt: true,
              },
            });
            if (!updated)
              throw new ConflictException(
                "Appointment changed; reload before confirming",
              );
            await tx.auditLog.create({
              data: {
                businessId,
                actorId: user.id,
                actorType: "USER",
                action: "APPOINTMENT_RESCHEDULE_CONFIRMED",
                resourceType: "Appointment",
                resourceId: appointmentId,
                result: "SUCCEEDED",
                metadata: {
                  previousStartsAt: row.startsAt.toISOString(),
                  previousEndsAt: row.endsAt.toISOString(),
                  startsAt: updated.startsAt.toISOString(),
                  endsAt: updated.endsAt.toISOString(),
                  customerAgreementDeclared: true,
                },
              },
            });
            return updated;
          },
          { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 },
        ),
      );
    } catch (error) {
      if (this.isOverlapError(error))
        throw new ConflictException("Appointment was updated concurrently");
      throw error;
    }
  }

  async cancelOwnConfirmed(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    expectedStatus: "PENDING" | "CONFIRMED",
    expectedUpdatedAt: string,
  ) {
    if (
      user.role !== "CUSTOMER" ||
      !["PENDING", "CONFIRMED"].includes(expectedStatus) ||
      !Number.isFinite(Date.parse(expectedUpdatedAt))
    )
      throw new ForbiddenException("Customer cancellation denied");
    const cancelled = await this.transitionAppointment(
      user,
      businessId,
      appointmentId,
      "CANCELLED",
      async (appointment, tx) => {
        const own = await tx.customer.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });
        if (!own || own.id !== appointment.customerId)
          throw new ForbiddenException("Customer cancellation denied");
        const settings = await tx.businessSettings.findUnique({
          where: { businessId },
        });
        if (!settings?.cancellationEnabled)
          throw new ForbiddenException("Customer cancellation is disabled");
        if (
          appointment.startsAt.getTime() <= Date.now() ||
          appointment.startsAt.getTime() - Date.now() <
            settings.cancellationWindowMinutes * 60000
        )
          throw new ConflictException("Cancellation window has closed");
        if (
          await tx.appointmentTicket.findFirst({
            where: { businessId, appointmentId },
            select: { id: true },
          })
        )
          throw new ConflictException(
            "Contact business to resolve linked sale",
          );
      },
      undefined,
      { status: expectedStatus, updatedAt: expectedUpdatedAt },
    );
    return customerAppointmentReceipt(cancelled);
  }

  async cancel(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    dto: CancelAppointmentDto,
  ) {
    const actor = await this.actor(user, businessId);
    const cancelled = await this.transitionAppointment(
      user,
      businessId,
      appointmentId,
      "CANCELLED",
      async (appointment, tx) => {
        const owns =
          !!actor.customer?.id && actor.customer.id === appointment.customerId;
        const assigned =
          actor.membership?.role === "STAFF" &&
          actor.membership.id === appointment.staffMemberId;
        if (!actor.manages && !owns && !assigned)
          throw new ForbiddenException("Appointment cancellation denied");
        if (owns) {
          const settings = await tx.businessSettings.findUnique({
            where: { businessId },
          });
          if (!settings?.cancellationEnabled)
            throw new ForbiddenException("Customer cancellation is disabled");
          if (
            appointment.startsAt.getTime() - Date.now() <
            settings.cancellationWindowMinutes * 60000
          )
            throw new ConflictException("Cancellation window has closed");
        }
      },
      dto.reason,
    );
    return actor.manages ||
      (actor.membership?.role === "STAFF" &&
        actor.membership.id === cancelled.staffMemberId)
      ? cancelled
      : customerAppointmentReceipt(cancelled);
  }

  async changeStatus(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    status: AppointmentStatus,
    reason?: string,
    expectedStatus?: AppointmentStatus,
    expectedUpdatedAt?: string,
  ) {
    if ((expectedStatus === undefined) !== (expectedUpdatedAt === undefined))
      throw new BadRequestException(
        "Both expected appointment fields are required",
      );
    if (
      expectedUpdatedAt !== undefined &&
      !Number.isFinite(Date.parse(expectedUpdatedAt))
    )
      throw new BadRequestException("Invalid appointment revision");
    const actor = await this.actor(user, businessId);
    return this.transitionAppointment(
      user,
      businessId,
      appointmentId,
      status,
      (appointment) => {
        if (
          !actor.manages &&
          !(
            actor.membership?.role === "STAFF" &&
            actor.membership.id === appointment.staffMemberId
          )
        )
          throw new ForbiddenException("Appointment status management denied");
      },
      reason,
      expectedStatus === undefined
        ? undefined
        : { status: expectedStatus, updatedAt: expectedUpdatedAt! },
    );
  }

  async statusHistory(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
  ) {
    await this.get(user, businessId, appointmentId);
    return this.prisma.appointmentStatusHistory.findMany({
      where: { businessId, appointmentId },
      orderBy: [{ changedAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        businessId: true,
        appointmentId: true,
        fromStatus: true,
        toStatus: true,
        changedAt: true,
        changedById: true,
        reason: true,
      },
    });
  }

  async scheduleOptions(user: AuthenticatedUser, businessId: string) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "staff_schedule:manage",
    );
    const items = await this.prisma.staff.findMany({
      where: { businessId, isActive: true },
      orderBy: [{ displayName: "asc" }, { id: "asc" }],
      take: 201,
      select: { id: true, displayName: true },
    });
    if (items.length > 200)
      throw new ConflictException("Staff selection exceeds current limit");
    return { businessId, items };
  }

  private async scheduleState(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    db: PrismaService,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "staff_schedule:manage",
      db,
    );
    const staff = await db.staff.findFirst({
      where: { businessId, id: staffId, isActive: true },
      select: { id: true, userId: true },
    });
    if (!staff) throw new NotFoundException("Active staff not found");
    const member = staff.userId
      ? await db.businessMember.findUnique({
          where: { userId_businessId: { userId: staff.userId, businessId } },
          select: { id: true },
        })
      : null;
    const memberId: string | null = member?.id ?? null;
    const scope = {
      businessId,
      OR: [{ staffId }, ...(memberId ? [{ businessMemberId: memberId }] : [])],
    };
    const business = await db.business.findUnique({
      where: { id: businessId },
      select: { timezone: true },
    });
    if (!business) throw new NotFoundException("Business not found");
    const hours: Prisma.StaffWorkingHourGetPayload<Record<string, never>>[] =
      await db.staffWorkingHour.findMany({
        where: scope,
        orderBy: { id: "asc" },
        take: 71,
      });
    const off: Prisma.StaffTimeOffGetPayload<Record<string, never>>[] =
      await db.staffTimeOff.findMany({
        where: { ...scope, endsAt: { gt: new Date() } },
        orderBy: { id: "asc" },
        take: 201,
      });
    if (hours.length > 70 || off.length > 200)
      throw new ConflictException("Schedule exceeds current review limit");
    const legacyHours = hours.some((h) => h.staffId !== staffId);
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          businessId,
          staffId,
          memberId,
          business.timezone,
          hours,
          off,
        ]),
      )
      .digest("hex");
    return {
      scope,
      memberId,
      snapshot: {
        businessId,
        staffId,
        timezone: business.timezone as string,
        revision,
        legacyHours,
        hours: hours.map((h) => ({
          id: h.id,
          dayOfWeek: h.dayOfWeek,
          startTime: h.startTime,
          endTime: h.endTime,
          isActive: h.isActive,
          legacy: h.staffId !== staffId,
        })),
        timeOff: off.map((o) => ({
          id: o.id,
          startsAt: o.startsAt.toISOString(),
          endsAt: o.endsAt.toISOString(),
          reason: o.reason,
          type: o.type,
          legacy: o.staffId !== staffId,
        })),
      },
    };
  }
  async confirmedSchedule(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
  ) {
    return (await this.scheduleState(user, businessId, staffId, this.prisma))
      .snapshot;
  }
  private async scheduleWrite<T>(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    expectedRevision: string,
    write: (
      tx: PrismaService,
      state: Awaited<ReturnType<AppointmentsService["scheduleState"]>>,
    ) => Promise<T>,
  ) {
    try {
      return await this.prisma.$transaction(
        async (tx: PrismaService) => {
          await tx.$queryRawUnsafe(
            APPOINTMENT_LOCK_SQL,
            `${businessId}:${staffId}`,
          );
          const state = await this.scheduleState(user, businessId, staffId, tx);
          if (state.memberId)
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:time-off:${state.memberId}`,
            );
          await tx.$queryRawUnsafe(
            APPOINTMENT_LOCK_SQL,
            `${businessId}:time-off:${staffId}`,
          );
          if (state.snapshot.revision !== expectedRevision)
            throw new ConflictException(
              "Schedule changed; reload before confirming",
            );
          await write(tx, state);
          return (await this.scheduleState(user, businessId, staffId, tx))
            .snapshot;
        },
        { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 },
      );
    } catch (error) {
      if (this.isOverlapError(error))
        throw new ConflictException("Schedule changed concurrently");
      throw error;
    }
  }
  private async scheduleAppointments(
    tx: PrismaService,
    businessId: string,
    staffId: string,
    memberId: string | null,
  ) {
    const rows: Array<{
      startsAt: Date;
      endsAt: Date;
      service: { bufferBeforeMinutes: number; bufferAfterMinutes: number };
    }> = await tx.appointment.findMany({
      where: {
        businessId,
        OR: [{ staffId }, ...(memberId ? [{ staffMemberId: memberId }] : [])],
        status: { in: BLOCKING_APPOINTMENT_STATUSES },
      },
      select: {
        startsAt: true,
        endsAt: true,
        service: {
          select: { bufferBeforeMinutes: true, bufferAfterMinutes: true },
        },
      },
      take: 1001,
    });
    if (rows.length > 1000)
      throw new ConflictException("Too many active appointments to review");
    return rows
      .map((r) => ({
        start: r.startsAt.getTime() - r.service.bufferBeforeMinutes * 60000,
        end: r.endsAt.getTime() + r.service.bufferAfterMinutes * 60000,
      }))
      .filter((r) => r.end > Date.now());
  }
  private async scheduleAudit(
    tx: PrismaService,
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    action: string,
  ) {
    await tx.auditLog.create({
      data: {
        businessId,
        actorId: user.id,
        actorType: "USER",
        action,
        resourceType: "Staff",
        resourceId: staffId,
        result: "SUCCEEDED",
      },
    });
  }
  private validateConfirmedHours(input: ConfirmedStaffHoursDto["hours"]) {
    const days = [
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY",
      "SUNDAY",
    ];
    const hours = input.map((h) => ({
      dayOfWeek: h.dayOfWeek,
      startTime: h.startTime,
      endTime: h.endTime,
      isActive: h.isActive ?? true,
    }));
    for (const h of hours) {
      if (
        !days.includes(h.dayOfWeek) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(h.startTime) ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(h.endTime) ||
        h.startTime >= h.endTime
      )
        throw new BadRequestException("Invalid working hours");
      if (
        hours.some(
          (o) =>
            o !== h &&
            o.dayOfWeek === h.dayOfWeek &&
            o.startTime < h.endTime &&
            o.endTime > h.startTime,
        )
      )
        throw new BadRequestException("Working hours overlap");
    }
    return { days, hours };
  }
  private async writeConfirmedHours(
    tx: PrismaService,
    state: Awaited<ReturnType<AppointmentsService["scheduleState"]>>,
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    { days, hours }: ReturnType<AppointmentsService["validateConfirmedHours"]>,
  ) {
    if (state.snapshot.legacyHours)
      throw new ConflictException(
        "Legacy member hours require migration before editing",
      );
    const appointments = await this.scheduleAppointments(
      tx,
      businessId,
      staffId,
      state.memberId,
    );
    for (const a of appointments) {
      const start = DateTime.fromMillis(a.start, {
          zone: state.snapshot.timezone,
        }),
        end = DateTime.fromMillis(a.end, { zone: state.snapshot.timezone });
      if (
        !start.isValid ||
        !end.isValid ||
        start.toISODate() !== end.toISODate() ||
        !hours.some((h) => {
          if (!h.isActive || h.dayOfWeek !== days[start.weekday - 1])
            return false;
          const from = DateTime.fromISO(start.toISODate() + "T" + h.startTime, {
            zone: state.snapshot.timezone,
          });
          const to = DateTime.fromISO(start.toISODate() + "T" + h.endTime, {
            zone: state.snapshot.timezone,
          });
          return (
            from.isValid &&
            to.isValid &&
            from.toMillis() <= a.start &&
            to.toMillis() >= a.end
          );
        })
      )
        throw new ConflictException(
          "Working hours would conflict with an active appointment",
        );
    }
    await tx.staffWorkingHour.deleteMany({
      where: { businessId, staffId },
    });
    if (hours.length)
      await tx.staffWorkingHour.createMany({
        data: hours.map((h) => ({
          ...h,
          businessId,
          staffId,
          businessMemberId: null,
        })),
      });
    await this.scheduleAudit(
      tx,
      user,
      businessId,
      staffId,
      "STAFF_HOURS_CONFIRMED",
    );
  }
  async confirmedHours(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    dto: ConfirmedStaffHoursDto,
  ) {
    const plan = this.validateConfirmedHours(dto.hours);
    return this.scheduleWrite(
      user,
      businessId,
      staffId,
      dto.expectedRevision,
      (tx, state) =>
        this.writeConfirmedHours(tx, state, user, businessId, staffId, plan),
    );
  }
  // Import is additive only. Review every expert (including matching existing
  // hours), lock in a stable order, and commit all writes or none.
  async confirmedHoursImport(
    user: AuthenticatedUser,
    businessId: string,
    dto: ConfirmedStaffHoursImportDto,
  ) {
    const entries = dto.entries;
    if (
      !Array.isArray(entries) ||
      entries.length < 2 ||
      entries.length > 50 ||
      entries.some(
        (e) =>
          !/^[A-Za-z0-9_-]{1,64}$/.test(e.staffId) ||
          !/^[a-f0-9]{64}$/.test(e.expectedRevision) ||
          !Array.isArray(e.hours) ||
          !e.hours.length ||
          e.hours.length > 35 ||
          e.hours.some((h) => h.isActive === false),
      ) ||
      new Set(entries.map((e) => e.staffId)).size !== entries.length ||
      entries.reduce((sum, e) => sum + e.hours.length, 0) > 50 ||
      !Number.isInteger(dto.expectedCount) ||
      dto.expectedCount < 1 ||
      dto.expectedCount > 50
    )
      throw new BadRequestException("Invalid staff hours import");
    const reviewed = entries
      .map((e) => ({ ...e, plan: this.validateConfirmedHours(e.hours) }))
      .sort((a, b) => a.staffId.localeCompare(b.staffId));
    const identity = (
      hours: readonly {
        dayOfWeek: string;
        startTime: string;
        endTime: string;
        isActive: boolean;
      }[],
    ) =>
      hours
        .map((h) => [h.dayOfWeek, h.startTime, h.endTime, h.isActive].join("/"))
        .sort()
        .join("|");
    try {
      return await this.prisma.$transaction(
        async (tx: PrismaService) => {
          await this.permissions.assertBusinessAccess(
            user,
            businessId,
            "staff_schedule:manage",
            tx,
          );
          // Same advisory lock namespaces as individual schedule/booking writes.
          for (const { staffId } of reviewed)
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:${staffId}`,
            );
          const states = [];
          for (const entry of reviewed) {
            const state = await this.scheduleState(
              user,
              businessId,
              entry.staffId,
              tx,
            );
            if (state.memberId)
              await tx.$queryRawUnsafe(
                APPOINTMENT_LOCK_SQL,
                `${businessId}:time-off:${state.memberId}`,
              );
            await tx.$queryRawUnsafe(
              APPOINTMENT_LOCK_SQL,
              `${businessId}:time-off:${entry.staffId}`,
            );
            const { snapshot } = state;
            if (
              snapshot.revision !== entry.expectedRevision ||
              snapshot.legacyHours ||
              (snapshot.hours.length > 0 &&
                identity(snapshot.hours) !== identity(entry.plan.hours))
            )
              throw new ConflictException(
                "Schedule changed; reload before confirming",
              );
            states.push({ entry, state });
          }
          const count = states.reduce(
            (sum, { entry, state }) =>
              sum + (state.snapshot.hours.length ? 0 : entry.plan.hours.length),
            0,
          );
          if (count !== dto.expectedCount)
            throw new ConflictException(
              "Import count changed; reload before confirming",
            );
          for (const { entry, state } of states)
            if (!state.snapshot.hours.length)
              await this.writeConfirmedHours(
                tx,
                state,
                user,
                businessId,
                entry.staffId,
                entry.plan,
              );
          const schedules = [];
          for (const { entry } of states)
            schedules.push(
              (await this.scheduleState(user, businessId, entry.staffId, tx))
                .snapshot,
            );
          return { businessId, count, schedules };
        },
        { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 },
      );
    } catch (error) {
      if (this.isOverlapError(error))
        throw new ConflictException("Schedule changed concurrently");
      throw error;
    }
  }
  async confirmedTimeOff(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    dto: ConfirmedStaffTimeOffDto,
    id?: string,
  ) {
    const startsAt = new Date(dto.startsAt),
      endsAt = new Date(dto.endsAt);
    if (
      !Number.isFinite(startsAt.getTime()) ||
      !Number.isFinite(endsAt.getTime()) ||
      startsAt.getTime() <= Date.now() ||
      startsAt >= endsAt
    )
      throw new BadRequestException("Invalid future time off");
    return this.scheduleWrite(
      user,
      businessId,
      staffId,
      dto.expectedRevision,
      async (tx, state) => {
        if (
          id &&
          !state.snapshot.timeOff.some(
            (o) =>
              o.id === id && !o.legacy && Date.parse(o.startsAt) > Date.now(),
          )
        )
          throw new ConflictException("Time off is unavailable for editing");
        if (
          state.snapshot.timeOff.some(
            (o) =>
              o.id !== id &&
              Date.parse(o.startsAt) < endsAt.getTime() &&
              Date.parse(o.endsAt) > startsAt.getTime(),
          )
        )
          throw new ConflictException("Time off overlaps another interval");
        const appointments = await this.scheduleAppointments(
          tx,
          businessId,
          staffId,
          state.memberId,
        );
        if (
          appointments.some(
            (a) => a.start < endsAt.getTime() && a.end > startsAt.getTime(),
          )
        )
          throw new ConflictException(
            "Time off overlaps an active appointment",
          );
        const data = {
          startsAt,
          endsAt,
          type: dto.type ?? "TIME_OFF",
          reason: dto.reason?.trim() || null,
        };
        if (id) {
          const updated = await tx.staffTimeOff.updateMany({
            where: { businessId, staffId, id },
            data,
          });
          if (updated.count !== 1)
            throw new ConflictException("Time off changed");
        } else
          await tx.staffTimeOff.create({
            data: {
              ...data,
              businessId,
              staffId,
              businessMemberId: null,
              createdByUserId: user.id,
            },
          });
        await this.scheduleAudit(
          tx,
          user,
          businessId,
          staffId,
          id ? "STAFF_TIME_OFF_UPDATED" : "STAFF_TIME_OFF_CREATED",
        );
      },
    );
  }
  async confirmedRemoveTimeOff(
    user: AuthenticatedUser,
    businessId: string,
    staffId: string,
    id: string,
    revision: string,
  ) {
    return this.scheduleWrite(
      user,
      businessId,
      staffId,
      revision,
      async (tx, state) => {
        if (
          !state.snapshot.timeOff.some(
            (o) =>
              o.id === id && !o.legacy && Date.parse(o.startsAt) > Date.now(),
          )
        )
          throw new ConflictException("Time off is unavailable for removal");
        const removed = await tx.staffTimeOff.deleteMany({
          where: { businessId, staffId, id },
        });
        if (removed.count !== 1)
          throw new ConflictException("Time off changed");
        await this.scheduleAudit(
          tx,
          user,
          businessId,
          staffId,
          "STAFF_TIME_OFF_REMOVED",
        );
      },
    );
  }

  async replaceStaffHours(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
    dto: ReplaceStaffWorkingHoursDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "staff_schedule:manage",
    );
    const target = await this.scheduleTarget(businessId, memberId);
    for (const hour of dto.hours)
      if (hour.startTime >= hour.endTime)
        throw new BadRequestException(
          "Staff working-hour start must be before end",
        );
    const byDay = new Map<string, typeof dto.hours>();
    for (const hour of dto.hours)
      byDay.set(hour.dayOfWeek, [...(byDay.get(hour.dayOfWeek) ?? []), hour]);
    for (const ranges of byDay.values()) {
      const sorted = [...ranges].sort((left, right) =>
        left.startTime.localeCompare(right.startTime),
      );
      if (
        sorted.some(
          (range, index) =>
            index > 0 && range.startTime < sorted[index - 1]!.endTime,
        )
      )
        throw new BadRequestException(
          "Staff working-hour intervals cannot overlap",
        );
    }
    return this.prisma.$transaction(async (tx: PrismaService) => {
      await tx.staffWorkingHour.deleteMany({
        where: { businessId, ...target.where },
      });
      if (dto.hours.length)
        await tx.staffWorkingHour.createMany({
          data: dto.hours.map((hour) => ({
            ...hour,
            businessId,
            ...target.data,
          })),
        });
      return tx.staffWorkingHour.findMany({
        where: { businessId, ...target.where },
        orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
      });
    });
  }
  async getStaffHours(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
  ) {
    await this.assertScheduleRead(user, businessId, memberId);
    const target = await this.scheduleTarget(businessId, memberId);
    return this.prisma.staffWorkingHour.findMany({
      where: { businessId, ...target.where },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }],
    });
  }
  async addTimeOff(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
    dto: CreateStaffTimeOffDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "staff_schedule:manage",
    );
    const target = await this.scheduleTarget(businessId, memberId);
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (startsAt >= endsAt)
      throw new BadRequestException("Time-off start must be before end");
    return this.withTimeOffLock(businessId, memberId, async (tx) => {
      const overlap = await tx.staffTimeOff.findFirst({
        where: {
          businessId,
          ...target.where,
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
        select: { id: true },
      });
      if (overlap)
        throw new ConflictException("Staff time-off intervals cannot overlap");
      return tx.staffTimeOff.create({
        data: {
          businessId,
          ...target.data,
          startsAt,
          endsAt,
          type: dto.type ?? "TIME_OFF",
          createdByUserId: user.id,
          reason: dto.reason,
        },
      });
    });
  }
  async listTimeOff(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
  ) {
    await this.assertScheduleRead(user, businessId, memberId);
    const target = await this.scheduleTarget(businessId, memberId);
    return this.prisma.staffTimeOff.findMany({
      where: { businessId, ...target.where },
      orderBy: { startsAt: "asc" },
    });
  }
  async deleteTimeOff(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
    timeOffId: string,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "staff_schedule:manage",
    );
    const target = await this.scheduleTarget(businessId, memberId);
    await this.withTimeOffLock(businessId, memberId, async (tx) => {
      const { count } = await tx.staffTimeOff.deleteMany({
        where: { id: timeOffId, businessId, ...target.where },
      });
      if (count === 0) throw new NotFoundException("Staff time-off not found");
    });
  }

  async updateTimeOff(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
    timeOffId: string,
    dto: UpdateStaffTimeOffDto,
  ) {
    await this.permissions.assertBusinessAccess(
      user,
      businessId,
      "staff_schedule:manage",
    );
    const target = await this.scheduleTarget(businessId, memberId);
    return this.withTimeOffLock(businessId, memberId, async (tx) => {
      const where = { id: timeOffId, businessId, ...target.where };
      const current = await tx.staffTimeOff.findFirst({ where });
      if (!current) throw new NotFoundException("Staff time-off not found");
      const startsAt = dto.startsAt ? new Date(dto.startsAt) : current.startsAt;
      const endsAt = dto.endsAt ? new Date(dto.endsAt) : current.endsAt;
      if (startsAt >= endsAt)
        throw new BadRequestException("Time-off start must be before end");
      const overlap = await tx.staffTimeOff.findFirst({
        where: {
          businessId,
          ...target.where,
          id: { not: timeOffId },
          startsAt: { lt: endsAt },
          endsAt: { gt: startsAt },
        },
        select: { id: true },
      });
      if (overlap)
        throw new ConflictException("Staff time-off intervals cannot overlap");
      return tx.staffTimeOff.update({
        where,
        data: {
          startsAt: dto.startsAt ? startsAt : undefined,
          endsAt: dto.endsAt ? endsAt : undefined,
          type: dto.type,
          reason: dto.reason,
        },
      });
    });
  }

  private withTimeOffLock<T>(
    businessId: string,
    memberId: string,
    run: (tx: PrismaService) => Promise<T>,
  ) {
    return this.prisma.$transaction(
      async (tx: PrismaService) => {
        await tx.$queryRawUnsafe(
          APPOINTMENT_LOCK_SQL,
          `${businessId}:time-off:${memberId}`,
        );
        return run(tx);
      },
      // Read the latest committed intervals after acquiring the lock.
      { isolationLevel: "ReadCommitted", maxWait: 5000, timeout: 10000 },
    );
  }

  private async transitionAppointment(
    user: AuthenticatedUser,
    businessId: string,
    appointmentId: string,
    toStatus: AppointmentStatus,
    authorize: (
      appointment: {
        customerId: string | null;
        staffMemberId: string | null;
        startsAt: Date;
      },
      tx: PrismaService,
    ) => void | Promise<void>,
    reason?: string,
    expected?: { status: AppointmentStatus; updatedAt: string },
  ) {
    try {
      return await this.retryAppointmentTransaction(
        async () =>
          this.prisma.$transaction(
            async (tx: PrismaService) => {
              await tx.$queryRawUnsafe(
                APPOINTMENT_LOCK_SQL,
                `${businessId}:appointment:${appointmentId}`,
              );
              const current = await tx.appointment.findFirst({
                where: { id: appointmentId, businessId },
              });
              if (!current)
                throw new NotFoundException("Appointment not found");
              await authorize(current, tx);
              const fromStatus = current.status as AppointmentStatus;
              if (
                expected &&
                (fromStatus !== expected.status ||
                  current.updatedAt?.toISOString() !== expected.updatedAt)
              )
                throw new ConflictException(
                  "Appointment changed; refresh before confirming",
                );
              if (!canTransitionAppointment(fromStatus, toStatus))
                throw new ConflictException(
                  `Invalid appointment transition: ${fromStatus} -> ${toStatus}`,
                );
              const changedAt = new Date();
              const updated = await tx.appointment.update({
                where: { id: appointmentId },
                data: {
                  status: toStatus,
                  ...timestampForStatus(toStatus, changedAt),
                  ...(toStatus === "CANCELLED"
                    ? {
                        cancelledById: user.id,
                        cancellationReason: reason,
                      }
                    : {}),
                },
                include: this.includes(),
              });
              await tx.appointmentStatusHistory.create({
                data: {
                  businessId,
                  appointmentId,
                  fromStatus,
                  toStatus,
                  changedAt,
                  changedById: user.id,
                  reason,
                },
              });
              return updated;
            },
            { isolationLevel: "Serializable", maxWait: 5000, timeout: 10000 },
          ),
        {
          code: "APPOINTMENT_TRANSITION_TRANSACTION_CONFLICT",
          message:
            "Refresh the appointment before confirming the status change.",
        },
      );
    } catch (error) {
      if (this.isOverlapError(error))
        throw new ConflictException("Appointment was updated concurrently");
      throw error;
    }
  }

  private async actorScope(user: AuthenticatedUser, businessId: string) {
    const value = await this.actor(user, businessId);
    if (value.manages) return {};
    if (value.membership?.role === "STAFF")
      return { staffMemberId: value.membership.id };
    if (value.customer) return { customerId: value.customer.id };
    throw new ForbiddenException("Appointment access denied");
  }
  private async actor(
    user: AuthenticatedUser,
    businessId: string,
    db: PrismaService = this.prisma,
  ) {
    const [membership, customer] = await Promise.all([
      db.businessMember.findUnique({
        where: { userId_businessId: { userId: user.id, businessId } },
        select: { id: true, role: true },
      }),
      db.customer.findUnique({
        where: { userId: user.id },
        select: { id: true },
      }),
    ]);
    const manages =
      user.role === "SUPER_ADMIN" ||
      ["BUSINESS_OWNER", "BUSINESS_ADMIN", "MANAGER"].includes(
        membership?.role,
      );
    return { membership, customer, manages };
  }
  private async assertScheduleRead(
    user: AuthenticatedUser,
    businessId: string,
    memberId: string,
  ) {
    const actor = await this.actor(user, businessId);
    if (actor.manages) return;
    const target = await this.scheduleTarget(businessId, memberId);
    const owns = target.staff
      ? target.staff.userId === user.id
      : actor.membership?.id === memberId;
    if (actor.membership?.role !== "STAFF" || !owns)
      throw new ForbiddenException("Staff schedule access denied");
  }
  private async scheduleTarget(businessId: string, id: string) {
    const staff = await this.prisma.staff.findFirst({
      where: { id, businessId },
      select: { id: true, userId: true },
    });
    if (staff)
      return {
        staff,
        where: { staffId: staff.id },
        data: { staffId: staff.id, businessMemberId: null },
      };
    await this.scopedMember(businessId, id);
    return {
      staff: null,
      where: { businessMemberId: id },
      data: { businessMemberId: id, staffId: null },
    };
  }
  private async scopedAppointment(businessId: string, id: string) {
    const value = await this.prisma.appointment.findFirst({
      where: { id, businessId },
    });
    if (!value) throw new NotFoundException("Appointment not found");
    return value;
  }
  private async scopedMember(businessId: string, id: string) {
    const value = await this.prisma.businessMember.findFirst({
      where: { id, businessId },
    });
    if (!value) throw new NotFoundException("Business member not found");
    return value;
  }
  private includes() {
    return {
      service: true,
      location: true,
      staffMember: {
        select: { id: true, user: { select: { id: true, email: true } } },
      },
      customer: {
        select: { id: true, user: { select: { id: true, email: true } } },
      },
    };
  }
  // Replay the whole transaction only after a confirmed rollback. A timeout
  // may hide a committed change and must never trigger another write.
  private async retryAppointmentTransaction<T>(
    run: (attempt: number) => Promise<T>,
    conflict = {
      code: "RESCHEDULE_TRANSACTION_CONFLICT",
      message: "Refresh the appointment before rescheduling.",
    },
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await run(attempt);
      } catch (error) {
        if (
          typeof error !== "object" ||
          !error ||
          !("code" in error) ||
          error.code !== "P2034"
        )
          throw error;
        if (attempt >= 2)
          throw new ConflictException({
            statusCode: 409,
            error: "Conflict",
            ...conflict,
          });
        await new Promise<void>((resolve) =>
          setTimeout(resolve, 20 * (attempt + 1)),
        );
      }
    }
  }
  private isOverlapError(error: unknown) {
    const detail = `${String(error)} ${JSON.stringify(error)}`;
    return (
      (typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "P2034") ||
      detail.includes("23P01") ||
      detail.includes("Appointment_no_staff_overlap")
    );
  }
}
