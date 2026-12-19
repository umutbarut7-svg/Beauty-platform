/* eslint-disable @typescript-eslint/consistent-type-imports */
import {
  Body,
  Get,
  Query,
  Controller,
  Inject,
  Post,
  Header,
  Param,
  ConflictException,
  BadRequestException,
  ForbiddenException,
} from "@nestjs/common";
import { isEmail, IsString, IsIn, Matches, MaxLength } from "class-validator";
import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { salonImport as setup } from "@beauty-platform/types";
import { CurrentUser } from "../auth/auth.decorators.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import {
  PermissionsService,
  type Permission,
} from "../auth/permissions.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { ResourceIdPipe } from "./resource-id.pipe.js";
import { normalizeSlug } from "./slug.js";

const permissions = {
  Müşteriler: ["customer:read", "customer:manage"],
  Komisyonlar: ["staff:read", "financial:read", "financial:manage"],
  Hizmetler: [
    "service:read",
    "service:create",
    "service_category:read",
    "service_category:create",
  ],
  Personel: ["staff:read", "staff:create", "location:read"],
  Uzmanlık: ["staff:read", "service:read", "staff_service:manage"],
} satisfies Record<string, Permission[]>;
class Draft {
  @IsString() @IsIn(Object.keys(permissions)) sheet!: keyof typeof permissions;
  @IsString() @MaxLength(30000) input!: string;
}
class HistoryQuery {
  @IsString() @IsIn(Object.keys(permissions)) sheet!: keyof typeof permissions;
}
class ReceiptQuery {
  @IsString() @IsIn(Object.keys(permissions)) sheet!: keyof typeof permissions;
  @IsString() @Matches(/^[a-f0-9]{64}$/) digest!: string;
}
class Approval extends Draft {
  @IsString() @Matches(/^[a-f0-9]{64}$/) digest!: string;
}
const hash = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const receiptId = (digest: string) => "salon-setup:" + digest;
const slug = (name: string) =>
  normalizeSlug(name).slice(0, 58).replace(/-+$/, "") +
  "-" +
  hash(setup.key(name)).slice(0, 12);
class RowProblem extends Error {}
function one<T>(matches: T[], label: string) {
  if (matches.length > 1)
    throw new RowProblem(label + " birden fazla kayıtla eşleşti.");
  return matches[0];
}
const same = (a: string, b: string) => setup.key(a) === setup.key(b);

@Controller("businesses/:businessId/setup-import")
export class SalonImportController {
  constructor(
    @Inject(PRISMA_SERVICE) private readonly db: PrismaService,
    private readonly access: PermissionsService,
  ) {}
  @Post("preview")
  @Header("Cache-Control", "private, no-store")
  preview(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: Draft,
  ) {
    return this.execute(u, b, dto);
  }
  @Post("confirm")
  @Header("Cache-Control", "private, no-store")
  confirm(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) b: string,
    @Body() dto: Approval,
  ) {
    return this.execute(u, b, dto, dto.digest);
  }
  // No draft, contacts or client-side persistence is required after sign-in.
  @Get("receipts")
  @Header("Cache-Control", "private, no-store")
  async history(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Query() { sheet }: HistoryQuery,
  ) {
    if (!Object.hasOwn(permissions, sheet)) throw new BadRequestException();
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const permission of permissions[sheet])
        await this.access.assertBusinessAccess(u, businessId, permission, tx);
      if (u.role === "STAFF") throw new ForbiddenException();
      const rows = await tx.auditLog.findMany({
        where: {
          businessId,
          actorId: u.id,
          actorType: "USER",
          action: "salon.setup_import",
          resourceType: "Business",
          resourceId: businessId,
          result: "SUCCEEDED",
          correlationId: { startsWith: "salon-setup:" },
          metadata: { path: ["sheet"], equals: sheet },
        },
        select: { correlationId: true, createdAt: true, metadata: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 6,
      });
      const items = rows
        .slice(0, 5)
        .map(({ correlationId, createdAt, metadata }) => {
          const digest = correlationId?.slice("salon-setup:".length);
          const limit = sheet === "Uzmanlık" ? 100 : 50;
          if (
            !digest ||
            !/^[a-f0-9]{64}$/.test(digest) ||
            !metadata ||
            typeof metadata !== "object" ||
            Array.isArray(metadata) ||
            metadata.sheet !== sheet ||
            typeof metadata.count !== "number" ||
            !Number.isInteger(metadata.count) ||
            metadata.count < 1 ||
            metadata.count > limit
          )
            throw new ConflictException("Invalid import evidence");
          const reviewed = metadata.reviewed ?? null;
          if (
            reviewed !== null &&
            (typeof reviewed !== "number" ||
              !Number.isInteger(reviewed) ||
              reviewed < metadata.count ||
              reviewed > limit)
          )
            throw new ConflictException("Invalid import totals");
          return {
            digest,
            createdAt: createdAt.toISOString(),
            count: metadata.count,
            reviewed,
          };
        });
      return { businessId, sheet, items, more: rows.length > 5 };
    });
  }
  // Read-only recovery of an ambiguous confirmation. A missing receipt
  // never proves that a write failed and must not trigger an automatic retry.
  @Post("receipt")
  @Header("Cache-Control", "private, no-store")
  async receipt(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
    @Body() { sheet, digest }: ReceiptQuery,
  ) {
    if (!Object.hasOwn(permissions, sheet) || !/^[a-f0-9]{64}$/.test(digest))
      throw new BadRequestException();
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const permission of permissions[sheet])
        await this.access.assertBusinessAccess(u, businessId, permission, tx);
      if (u.role === "STAFF") throw new ForbiddenException();
      const rows = await tx.auditLog.findMany({
        where: {
          businessId,
          actorId: u.id,
          actorType: "USER",
          action: "salon.setup_import",
          resourceType: "Business",
          resourceId: businessId,
          result: "SUCCEEDED",
          correlationId: receiptId(digest),
        },
        select: { metadata: true },
        take: 2,
      });
      const metadata = rows.length === 1 ? rows[0]?.metadata : null;
      const count =
        metadata &&
        typeof metadata === "object" &&
        !Array.isArray(metadata) &&
        metadata.sheet === sheet
          ? metadata.count
          : null;
      if (
        typeof count === "number" &&
        Number.isInteger(count) &&
        count > 0 &&
        count <= (sheet === "Uzmanlık" ? 100 : 50)
      )
        return { businessId, sheet, digest, state: "CONFIRMED", count };
      return { businessId, sheet, digest, state: "UNVERIFIED" };
    });
  }
  // Reconcile the entire original workbook, even after reloading a panel.
  // Only row counts leave the database; no customer or source data in audit metadata.
  @Get("full-salon/status")
  @Header("Cache-Control", "private, no-store")
  async fullSalonStatus(
    @CurrentUser() u: AuthenticatedUser,
    @Param("businessId", ResourceIdPipe) businessId: string,
  ) {
    return this.db.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const permission of permissions.Müşteriler)
        await this.access.assertBusinessAccess(u, businessId, permission, tx);
      if (u.role === "STAFF") throw new ForbiddenException();
      const rows = await tx.fullSalonCustomerSource.findMany({
        where: { businessId },
        select: {
          rowNumber: true,
          sourceTotal: true,
          sourceDigest: true,
          contactReview: true,
          customer: { select: { archivedAt: true, mergedIntoId: true } },
        },
        orderBy: { rowNumber: "asc" },
      });
      const first = rows[0];
      const total = first?.sourceTotal ?? 0;
      if (
        rows.some(
          (row) =>
            row.sourceTotal !== total ||
            row.sourceDigest !== first?.sourceDigest ||
            row.rowNumber > total,
        )
      )
        throw new ConflictException("Full Salon source reconciliation failed");
      return {
        businessId,
        total,
        imported: rows.length,
        active: rows.filter(
          (r) => !r.customer.archivedAt && !r.customer.mergedIntoId,
        ).length,
        contactReview: rows.filter((r) => r.contactReview).length,
        missingRows: Array.from({ length: total }, (_, i) => i + 1).filter(
          (n) => !rows.some((r) => r.rowNumber === n),
        ),
      };
    });
  }
  private async executeFullSalon(
    u: AuthenticatedUser,
    businessId: string,
    input: string,
    rows: ReturnType<typeof setup.parse>,
    approved?: string,
  ) {
    const sources = rows.map((row) => {
      if (!("fullSalon" in row) || !row.fullSalon)
        throw new BadRequestException("Invalid Full Salon source rows");
      return { row, source: row.fullSalon };
    });
    const first = sources[0]!.source;
    try {
      return await this.db.$transaction(
        async (tx: Prisma.TransactionClient) => {
          for (const permission of permissions.Müşteriler)
            await this.access.assertBusinessAccess(
              u,
              businessId,
              permission,
              tx,
            );
          if (u.role === "STAFF") throw new ForbiddenException();
          if (approved)
            await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId} FOR UPDATE`;
          const business = await tx.business.findUnique({
            where: { id: businessId },
            select: { status: true },
          });
          if (business?.status !== "ACTIVE")
            throw new ConflictException("Business unavailable for setup");
          const previous = await tx.fullSalonCustomerSource.findMany({
            where: { businessId },
            select: {
              rowNumber: true,
              sourceTotal: true,
              sourceDigest: true,
              rowDigest: true,
              customerId: true,
              phoneDigits: true,
            },
          });
          if (
            previous.some(
              (p) =>
                p.sourceDigest !== first.digest ||
                p.sourceTotal !== first.total,
            )
          )
            throw new ConflictException(
              "Farklı Full Salon açılış listesi; kayıtlar değiştirilmedi.",
            );
          const refs: unknown[] = [],
            add: boolean[] = [];
          const writes: Array<() => Promise<void>> = [];
          // All rows remain distinct even when contact or name matches an
          // existing customer. Only unique, syntactically valid contact may
          // become active CRM contact; historical source always remains private.
          for (const { row, source } of sources) {
            const rowDigest = hash(source);
            const existing = previous.find(
              (p) => p.rowNumber === source.rowNumber,
            );
            if (existing) {
              if (existing.rowDigest !== rowDigest)
                throw new ConflictException("Full Salon source row changed");
              add.push(false);
              refs.push([source.rowNumber, existing.customerId]);
              continue;
            }
            const phoneAliases = row.c ? setup.customerPhoneAliases(row.c) : [];
            const matches =
              row.c || row.d
                ? await tx.businessCustomer.findMany({
                    where: {
                      businessId,
                      OR: [
                        ...(row.c ? [{ phone: { in: phoneAliases } }] : []),
                        ...(row.d
                          ? [
                              {
                                email: {
                                  equals: row.d,
                                  mode: Prisma.QueryMode.insensitive,
                                },
                              },
                              {
                                alternateEmail: {
                                  equals: row.d,
                                  mode: Prisma.QueryMode.insensitive,
                                },
                              },
                            ]
                          : []),
                      ],
                    },
                    select: {
                      id: true,
                      phone: true,
                      email: true,
                      alternateEmail: true,
                    },
                    orderBy: { id: "asc" },
                  })
                : [];
            const repeated = sources.some(
              (other) =>
                other.source.rowNumber !== source.rowNumber &&
                ((row.c && other.row.c === row.c) ||
                  (row.d && other.row.d === row.d)),
            );
            const phoneDigits = source.originalPhone.replace(/\D/g, "");
            const localDigits = row.c.replace(/\D/g, "");
            const priorSource =
              !!localDigits &&
              previous.some(
                (p) =>
                  p.phoneDigits &&
                  (p.phoneDigits === phoneDigits ||
                    phoneAliases.some(
                      (alias) => alias.replace(/\D/g, "") === p.phoneDigits,
                    )),
              );
            const contactReview =
              source.contactReview ||
              repeated ||
              priorSource ||
              matches.length > 0;
            const phone = !contactReview && row.c ? row.c : null;
            const email =
              !contactReview && row.d && isEmail(row.d) ? row.d : null;
            refs.push([
              source.rowNumber,
              contactReview,
              matches.map((m) => m.id),
            ]);
            add.push(true);
            writes.push(async () => {
              const customer = await tx.businessCustomer.create({
                data: {
                  businessId,
                  firstName: row.a,
                  lastName: row.b || null,
                  phone,
                  email,
                  source: "FULL_SALON_OPENING",
                  bookingProfile: false,
                  userCustomerId: null,
                  marketingConsent: false,
                  smsConsent: false,
                  emailConsent: false,
                },
                select: { id: true },
              });
              await tx.fullSalonCustomerSource.create({
                data: {
                  businessId,
                  customerId: customer.id,
                  rowNumber: source.rowNumber,
                  sourceTotal: source.total,
                  sourceDigest: source.digest,
                  rowDigest,
                  fullName: source.fullName,
                  originalPhone: source.originalPhone,
                  originalEmail: source.originalEmail,
                  fileNo: source.fileNo,
                  phoneDigits,
                  contactReview,
                },
              });
            });
          }
          const digest = hash([
            businessId,
            u.id,
            "Müşteriler",
            input,
            refs,
            add,
          ]);
          if (!approved) return { businessId, digest, add };
          if (approved !== digest || !writes.length)
            throw new ConflictException("Refresh setup preview");
          for (const write of writes) await write();
          await tx.auditLog.create({
            data: {
              businessId,
              actorId: u.id,
              actorType: "USER",
              action: "salon.setup_import",
              resourceType: "Business",
              resourceId: businessId,
              result: "SUCCEEDED",
              correlationId: receiptId(digest),
              metadata: {
                sheet: "Müşteriler",
                count: writes.length,
                reviewed: rows.length,
              },
            },
          });
          return { businessId, digest, count: writes.length };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
          timeout: 15000,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException(
          "Müşteri kayıtları değişti. Önizlemeyi yenileyin.",
        );
      throw error;
    }
  }
  private async execute(
    u: AuthenticatedUser,
    businessId: string,
    { sheet, input }: Draft,
    approved?: string,
  ) {
    if (!Object.hasOwn(permissions, sheet)) throw new BadRequestException();
    let rows: ReturnType<typeof setup.parse>;
    try {
      rows = setup.parse(sheet, input);
    } catch {
      throw new BadRequestException("Invalid setup rows");
    }
    if (rows.some((row) => "fullSalon" in row && row.fullSalon))
      return this.executeFullSalon(u, businessId, input, rows, approved);
    const where = { businessId };
    const result = this.db.$transaction(
      async (tx: Prisma.TransactionClient) => {
        for (const permission of permissions[sheet])
          await this.access.assertBusinessAccess(u, businessId, permission, tx);
        if (u.role === "STAFF") throw new ForbiddenException();
        if (approved)
          await tx.$queryRaw`SELECT id FROM "Business" WHERE id=${businessId} FOR UPDATE`;
        const business = await tx.business.findUnique({
          where: { id: businessId },
          select: { currency: true, status: true },
        });
        if (
          !business ||
          business.status !== "ACTIVE" ||
          (sheet === "Hizmetler" && business.currency !== "TRY")
        )
          throw new ConflictException("Business unavailable for setup");
        const services =
          sheet === "Personel" ||
          sheet === "Komisyonlar" ||
          sheet === "Müşteriler"
            ? []
            : await tx.service.findMany({
                where,
                select: {
                  id: true,
                  name: true,
                  isActive: true,
                  categoryId: true,
                  serviceGroup: true,
                  subgroup: true,
                  series: true,
                  modelName: true,
                  measure: true,
                  price: true,
                  durationMinutes: true,
                  isBookable: true,
                  currency: true,
                },
              });
        const staff =
          sheet === "Hizmetler" || sheet === "Müşteriler"
            ? []
            : await tx.staff.findMany({
                where,
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  displayName: true,
                  isActive: true,
                  acceptsBookings: true,
                  locations: { select: { locationId: true } },
                  services: { select: { serviceId: true, isActive: true } },
                },
              });
        const branches =
          sheet === "Personel"
            ? await tx.location.findMany({
                where,
                select: { name: true, id: true, isActive: true },
              })
            : [];
        const categories =
          sheet === "Hizmetler"
            ? await tx.serviceCategory.findMany({
                where,
                select: { name: true, id: true, isActive: true },
              })
            : [];
        const contacts =
          sheet === "Müşteriler"
            ? await tx.businessCustomer.findMany({
                where: {
                  businessId,
                  OR: rows.flatMap(
                    ({ c, d }): Prisma.BusinessCustomerWhereInput[] => [
                      ...(c
                        ? [{ phone: { in: setup.customerPhoneAliases(c) } }]
                        : []),
                      ...(d
                        ? [
                            {
                              email: {
                                equals: d,
                                mode: Prisma.QueryMode.insensitive,
                              },
                            },
                            {
                              alternateEmail: {
                                equals: d,
                                mode: Prisma.QueryMode.insensitive,
                              },
                            },
                          ]
                        : []),
                    ],
                  ),
                },
                select: {
                  id: true,
                  firstName: true,
                  lastName: true,
                  phone: true,
                  email: true,
                  alternateEmail: true,
                  archivedAt: true,
                  mergedIntoId: true,
                  updatedAt: true,
                },
              })
            : [];
        // Exact normalized names are only conflict hints, never identity keys.
        // Search the selected tenant during preview AND the locked confirmation.
        // Contact-bearing rows are also checked against prior contactless cards.
        const nameConflicts = new Set(
          sheet === "Müşteriler"
            ? (
                await tx.$queryRaw<{ row_index: number }[]>`
                SELECT DISTINCT draft.row_index
                FROM "BusinessCustomer" AS customer
                JOIN (VALUES ${Prisma.join(rows.map(({ a, b, c, d }, index) => Prisma.sql`(${index}::int, ${setup.customerNameReviewKey(a)}::text, ${setup.customerNameReviewKey(b)}::text, ${!c && !d}::boolean)`))})
                  AS draft(row_index, first_name, last_name, crm_only)
                  ON lower(translate(normalize(regexp_replace(btrim(customer."firstName"), ' +', ' ', 'g')), 'IİıÇĞÖŞÜ', 'iiiçğöşü')) = draft.first_name
                  AND lower(translate(normalize(regexp_replace(btrim(customer."lastName"), ' +', ' ', 'g')), 'IİıÇĞÖŞÜ', 'iiiçğöşü')) = draft.last_name
                WHERE customer."businessId" = ${businessId}
                  AND (draft.crm_only OR (customer.phone IS NULL AND customer.email IS NULL AND customer."alternateEmail" IS NULL))
              `
              ).map(({ row_index }) => row_index)
            : [],
        );
        const customers: Prisma.BusinessCustomerCreateManyInput[] = [];
        const actions: (() => Promise<void>)[] = [];
        const links: Prisma.StaffProfileServiceCreateManyInput[] = [];
        const refs: string[][] = [];
        const add: boolean[] = [];
        for (const [index, row] of rows.entries()) {
          const { a, b, c, d, enabled } = row;
          try {
            if (sheet === "Müşteriler") {
              if (nameConflicts.has(index))
                throw new RowProblem(
                  "İletişimsiz aynı adlı müşteriyle çakışma var. Müşteri kartını elle kontrol edin; otomatik birleştirme yapılmaz.",
                );
              if (d && !isEmail(d))
                throw new RowProblem("E-posta biçimini kontrol edin.");
              const phones = c ? setup.customerPhoneAliases(c) : [];
              const existing = one(
                contacts.filter(
                  (row) =>
                    (row.phone && phones.includes(row.phone)) ||
                    (d &&
                      (row.email?.toLowerCase() === d ||
                        row.alternateEmail?.toLowerCase() === d)),
                ),
                "İletişim bilgisi",
              );
              if (
                existing &&
                (existing.archivedAt ||
                  existing.mergedIntoId ||
                  !same(existing.firstName ?? "", a) ||
                  !same(existing.lastName ?? "", b) ||
                  (c &&
                    (!existing.phone || !phones.includes(existing.phone))) ||
                  (d && existing.email?.toLowerCase() !== d))
              )
                throw new RowProblem(
                  "Mevcut müşteriyle çakışma var. Müşteri kartını kontrol edin.",
                );
              refs.push(
                existing ? [existing.id, existing.updatedAt.toISOString()] : [],
              );
              add.push(!existing);
              if (!existing)
                customers.push({
                  businessId,
                  firstName: a,
                  lastName: b,
                  phone: c || null,
                  email: d || null,
                  marketingConsent: false,
                  smsConsent: false,
                  emailConsent: false,
                  ...(!c && !d
                    ? {
                        source: "SALON_SETUP_CRM_ONLY",
                        bookingProfile: false,
                        userCustomerId: null,
                      }
                    : {}),
                });
            } else if (sheet === "Komisyonlar") {
              const person = one(
                staff.filter((s) => same(s.displayName, a)),
                "Personel",
              );
              if (!person?.isActive)
                throw new RowProblem("Etkin personel kaydını kontrol edin.");
              const staffId = person.id;
              if (approved) {
                // Use the same row lock as StaffPerformanceService.recordRate.
                const locked = await tx.$queryRaw<
                  { id: string }[]
                >`SELECT id FROM "Staff" WHERE "businessId"=${businessId} AND id=${staffId} AND "displayName"=${person.displayName} AND "isActive" FOR UPDATE`;
                if (!locked.length)
                  throw new ConflictException("Staff changed");
              }
              const latest = await tx.staffCommissionRate.findFirst({
                where: { businessId, staffId },
                orderBy: [{ effectiveAt: "desc" }, { id: "desc" }],
              });
              const basisPoints = Math.round(Number(b.replace(",", ".")) * 100);
              if (latest && latest.basisPoints !== basisPoints)
                throw new RowProblem(
                  "Mevcut oran farklı. Değişikliği hakediş ekranından yapın.",
                );
              refs.push([staffId, latest?.id ?? ""]);
              add.push(!latest);
              if (!latest)
                actions.push(async () => {
                  await tx.staffCommissionRate.create({
                    data: {
                      businessId,
                      staffId,
                      actorId: u.id,
                      basisPoints,
                      reason: c,
                      requestId: "initial_" + hash([businessId, staffId]),
                    },
                  });
                });
            } else if (sheet === "Personel") {
              const location = one(
                branches.filter((l) => same(l.name, d)),
                "Şube",
              );
              if (!location?.isActive)
                throw new RowProblem("Önce etkin bir şube oluşturun.");
              const existing = one(
                staff.filter(
                  (s) =>
                    same(s.displayName, c) ||
                    (same(s.firstName, a) && same(s.lastName, b)),
                ),
                "Personel",
              );
              if (
                existing &&
                (!same(existing.displayName, c) ||
                  !same(existing.firstName, a) ||
                  !same(existing.lastName, b) ||
                  existing.acceptsBookings !== enabled ||
                  !existing.isActive ||
                  !existing.locations.some((l) => l.locationId === location.id))
              )
                throw new RowProblem("Mevcut personel bilgileri farklı.");
              refs.push([location.id, existing?.id ?? ""]);
              add.push(!existing);
              if (!existing)
                actions.push(async () => {
                  const person = await tx.staff.create({
                    data: {
                      businessId,
                      firstName: a,
                      lastName: b,
                      displayName: c,
                      acceptsBookings: enabled,
                    },
                  });
                  await tx.staffLocation.create({
                    data: {
                      businessId,
                      staffId: person.id,
                      locationId: location.id,
                    },
                  });
                });
            } else if (sheet === "Hizmetler") {
              const category = one(
                categories.filter((x) => same(x.name, a)),
                "Kategori",
              );
              if (category && !category.isActive)
                throw new RowProblem("Kategori kapalı.");
              const { serviceName, option } = row;
              if (
                services.some((x) =>
                  option.serviceGroup
                    ? !x.serviceGroup && same(x.name, b)
                    : x.serviceGroup && same(x.serviceGroup, b),
                )
              )
                throw new RowProblem(
                  "Düz hizmet ve model grubu çakışıyor. Mevcut hizmeti düzenleyin.",
                );
              const existing = one(
                services.filter(
                  (x) =>
                    same(x.name, serviceName) ||
                    (option.serviceGroup &&
                      x.serviceGroup &&
                      setup.modelKey(x) === setup.modelKey(option)),
                ),
                "Hizmet",
              );
              const price = d.replace(",", ".");
              if (
                existing &&
                (!existing.isActive ||
                  !same(existing.name, serviceName) ||
                  (Object.keys(option) as (keyof typeof option)[]).some(
                    (k) => !same(existing[k] ?? "", option[k] ?? ""),
                  ) ||
                  existing.categoryId !== category?.id ||
                  !existing.price.equals(price) ||
                  existing.currency !== "TRY" ||
                  existing.durationMinutes !== Number(c) ||
                  existing.isBookable !== enabled)
              )
                throw new RowProblem("Mevcut hizmet bilgileri farklı.");
              refs.push([category?.id ?? "", existing?.id ?? ""]);
              add.push(!existing);
              if (!existing)
                actions.push(async () => {
                  let parent = categories.find((x) => same(x.name, a));
                  if (!parent) {
                    parent = await tx.serviceCategory.create({
                      data: { businessId, name: a, slug: slug(a) },
                    });
                    categories.push(parent);
                  }
                  await tx.service.create({
                    data: {
                      businessId,
                      categoryId: parent.id,
                      ...option,
                      name: serviceName,
                      slug: slug(serviceName),
                      durationMinutes: Number(c),
                      price,
                      currency: "TRY",
                      isBookable: enabled,
                    },
                  });
                });
            } else {
              const person = one(
                staff.filter((s) => same(s.displayName, a)),
                "Personel",
              );
              const service = one(
                services.filter((s) => same(s.name, b)),
                "Hizmet",
              );
              if (!person?.isActive || !service?.isActive)
                throw new RowProblem("Önce personel ve hizmeti etkinleştirin.");
              const existing = person.services.find(
                (x) => x.serviceId === service.id,
              );
              if (existing && !existing.isActive)
                throw new RowProblem("Mevcut uzmanlık kapalı.");
              refs.push([person.id, service.id]);
              add.push(!existing);
              if (!existing)
                links.push({
                  businessId,
                  staffId: person.id,
                  serviceId: service.id,
                });
            }
          } catch (error) {
            if (!(error instanceof RowProblem)) throw error;
            if (approved) throw new ConflictException("Setup changed");
            return {
              businessId,
              problem: add.length + 1 + ". satır · " + error.message,
            };
          }
        }
        const digest = hash([businessId, u.id, sheet, input, refs, add]);
        if (!approved) return { businessId, digest, add };
        const count = actions.length + links.length + customers.length;
        if (digest !== approved || !count)
          throw new ConflictException("Refresh setup preview");
        if (links.length) {
          const saved = await tx.staffProfileService.createMany({
            data: links,
          });
          if (saved.count !== links.length)
            throw new ConflictException("Refresh setup preview");
        }
        if (customers.length) {
          const saved = await tx.businessCustomer.createMany({
            data: customers,
          });
          if (saved.count !== customers.length)
            throw new ConflictException("Refresh setup preview");
        }
        for (const write of actions) await write();
        await tx.auditLog.create({
          data: {
            businessId,
            actorId: u.id,
            actorType: "USER",
            action: "salon.setup_import",
            resourceType: "Business",
            resourceId: businessId,
            result: "SUCCEEDED",
            correlationId: receiptId(digest),
            metadata: { sheet, count, reviewed: rows.length },
          },
        });
        return { businessId, digest, count };
      },
      {
        isolationLevel:
          sheet === "Müşteriler" ? "Serializable" : "ReadCommitted",
        timeout: 15000,
      },
    );
    return result.catch((error: unknown) => {
      if (
        sheet === "Müşteriler" &&
        error instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(error.code)
      )
        throw new ConflictException(
          "Müşteri kayıtları değişti. Önizlemeyi yenileyin.",
        );
      throw error;
    });
  }
}
