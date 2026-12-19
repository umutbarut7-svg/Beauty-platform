import { execFileSync } from "node:child_process";
import { PrismaService } from "../src/database/prisma.service.js";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { ValidationPipe } from "@nestjs/common";
import {
  FastifyAdapter,
  type NestFastifyApplication,
} from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { DateTime } from "luxon";
import { PrismaClient, type DayOfWeek } from "@prisma/client";
import {
  businessInventory,
  businessAppointments,
  productOrders,
  businessWeek,
  salonImport,
  MvpApiClient,
  recordAppointmentMaterials,
  previewAppointmentMaterials,
  readCustomerFormulas,
  readAppointmentFormulas,
  readFormulaDraft,
  type B2BQuote,
  recordAgreedPurchase,
  receivePurchase,
} from "@beauty-platform/types";
import { hash } from "bcryptjs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { AppModule } from "../src/app.module.js";

const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
)
  throw new Error("Salon day acceptance requires disposable CI PostgreSQL");

const hosted =
  process.env.GITHUB_ACTIONS === "true" &&
  process.env.RUNNER_ENVIRONMENT === "github-hosted";
const source = "pilot_" + randomUUID().replaceAll("-", "");
const url = hosted
  ? databaseUrl.replace("beauty_platform_ci", source)
  : databaseUrl;
const db = new PrismaClient({ datasourceUrl: url });
function recovery(action: "prepare" | "verify" | "cleanup") {
  execFileSync(
    "python3",
    [
      "-B",
      resolve(process.cwd(), "integration/pilot-recovery.py"),
      action,
      source,
    ],
    { stdio: "inherit", timeout: 80000 },
  );
}
let prepared = false;
beforeAll(() => {
  if (hosted) {
    recovery("prepare");
    prepared = true;
  }
}, 90000);
afterAll(async () => {
  try {
    await db.$disconnect();
  } finally {
    if (prepared) recovery("cleanup");
  }
}, 90000);

it(
  "reconciles one salon day through discovery, booking, consumption, split payment, staff earnings and B2B delivery",
  () => salonDay("day"),
  30_000,
);
it(
  "reconciles mixed booking and mobile pickup after a lost receipt, competing delivery and refund",
  () => salonDay("cart"),
  30_000,
);
it(
  "opens private supplies once and rolls back the whole batch on duplicate SKU",
  () => salonDay("supplies"),
  30_000,
);
if (hosted)
  it(
    "restores and reconciles the complete synthetic day on a second database",
    () => recovery("verify"),
    90000,
  );
async function salonDay(scenario: "day" | "cart" | "supplies") {
  // Keep the disposable tenant within business hours even on midnight CI runs.
  // No overrides of the database clock or system time.
  const now = DateTime.utc();
  const timezone = [
    "Europe/Istanbul",
    "Asia/Tokyo",
    "Pacific/Honolulu",
    "UTC",
    "America/New_York",
  ].find((zone) => {
    const h = now.setZone(zone).hour;
    return h >= 5 && h < 16;
  })!;
  const day = now.setZone(timezone);
  const date = day.toISODate()!;
  const key = randomUUID();
  const password = randomUUID();
  const passwordHash = await hash(password, 12);
  async function tenant(prefix: string) {
    const owner = await db.user.create({
      data: {
        email: `${prefix}-${key}@example.test`,
        passwordHash,
        role: "BUSINESS_OWNER",
      },
    });
    const business = await db.business.create({
      data: {
        name: prefix,
        slug: `${prefix}-${key}`,
        timezone,
        isPublic: true,
      },
    });
    await db.businessMember.create({
      data: {
        businessId: business.id,
        userId: owner.id,
        role: "BUSINESS_OWNER",
      },
    });
    return { owner, businessId: business.id };
  }
  const [buyer, supplier] = await Promise.all([
    tenant("day-salon"),
    tenant("day-supplier"),
  ]);
  const { businessId } = buyer;
  await db.supplierProfile.create({
    data: {
      businessId: supplier.businessId,
      kind: "WHOLESALER",
      description: "Synthetic",
      isListed: true,
    },
  });
  const source = await db.catalogProduct.create({
    data: {
      businessId: supplier.businessId,
      sku: "CARE",
      name: "Day mask",
      price: "4",
      currency: "TRY",
      unit: "G",
      b2bAvailable: true,
    },
  });
  const category = await db.serviceCategory.create({
    data: { businessId, name: "Care", slug: "care" },
  });
  const service = await db.service.create({
    data: {
      businessId,
      categoryId: category.id,
      name: "Care",
      slug: "care",
      durationMinutes: 30,
      price: "100",
      currency: "TRY",
    },
  });
  const staff = await db.staff.create({
    data: {
      businessId,
      firstName: "CI",
      lastName: "Staff",
      displayName: "CI Staff",
    },
  });

  const customer = await db.user.create({
    data: {
      email: `day-customer-${key}@example.test`,
      passwordHash,
      role: "CUSTOMER",
      customer: { create: {} },
    },
  });
  const location = await db.location.create({
    data: {
      businessId,
      name: "CI salon",
      address: "Synthetic",
      city: "Test",
      timezone,
    },
  });
  const staffId = staff.id,
    serviceId = service.id,
    locationId = location.id;
  const dayOfWeek = [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ][day.weekday - 1] as DayOfWeek;
  await db.businessSettings.create({
    data: { businessId, timezone, appointmentIntervalMinutes: 30 },
  });
  await db.staffLocation.create({ data: { businessId, staffId, locationId } });
  await db.staffProfileService.create({
    data: { businessId, staffId, serviceId },
  });
  await db.workingHour.create({
    data: {
      businessId,
      dayOfWeek,
      isOpen: true,
      openTime: "09:00",
      closeTime: "19:00",
    },
  });
  await db.staffWorkingHour.create({
    data: {
      businessId,
      staffId,
      dayOfWeek,
      startTime: "09:00",
      endTime: "19:00",
    },
  });
  vi.stubEnv("ORZELL_EVERYWHERE_ENABLED", "true");
  vi.stubEnv(
    "ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED",
    businessId + "/" + serviceId,
  );
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("JWT_ACCESS_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_REFRESH_SECRET", randomUUID() + randomUUID());
  vi.stubEnv("JWT_ACCESS_TTL", "15m");
  vi.stubEnv("JWT_REFRESH_TTL", "30d");
  vi.stubEnv("MVP_REDIS_ENABLED", "false");
  vi.stubEnv("MVP_INVENTORY_ENABLED", "true");
  vi.stubEnv("MVP_B2B_ENABLED", "true");
  let app: NestFastifyApplication | undefined;
  try {
    const module = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(
        new (PrismaService as unknown as typeof PrismaClient)({
          datasourceUrl: url,
        }),
      )
      .compile();
    app = module.createNestApplication<NestFastifyApplication>(
      new FastifyAdapter(),
    );
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.listen(0, "127.0.0.1");
    const client = new MvpApiClient(await app.getUrl());
    const vendor = new MvpApiClient(await app.getUrl());
    const visitor = new MvpApiClient(await app.getUrl());
    await Promise.all([
      visitor.signIn("login", customer.email, password),
      client.signIn("login", buyer.owner.email, password),
      vendor.signIn("login", supplier.owner.email, password),
    ]);

    // From here on all state changes go through the authenticated application.
    const base = "/businesses/" + businessId;
    const financial = base + "/financial";
    if (scenario === "supplies") {
      const input =
        "UNIT-A\tBrush\t4\t12,75\tADET\nNET-B\tPowder\t3\t25\t37,5\t8,125";
      const key = randomUUID();
      const command = businessInventory.prepareProductImport(
        businessId,
        key,
        input,
        "supplies",
      );
      const submit = (api: MvpApiClient) =>
        businessInventory.postProductImport(api, businessId, command);
      const verifyBatch = (actor: MvpApiClient) =>
        businessInventory.readProductImportReceipt(actor, businessId, command);
      await expect(verifyBatch(client)).rejects.toMatchObject({ status: 404 });
      await expect(submit(vendor)).rejects.toMatchObject({ status: 403 });
      expect(await db.catalogProduct.count({ where: { businessId } })).toBe(0);
      const [one, two] = await Promise.all([submit(client), submit(client)]);
      expect(two).toEqual(one);
      expect(one).toHaveLength(2);
      expect(await verifyBatch(client)).toEqual(one);
      await expect(verifyBatch(vendor)).rejects.toMatchObject({ status: 403 });
      await expect(
        businessInventory.readProductImportReceipt(
          client,
          businessId,
          businessInventory.prepareProductImport(
            businessId,
            key,
            input.replace("37,5", "40"),
            "supplies",
          ),
        ),
      ).rejects.toMatchObject({ status: 404 });
      await expect(
        businessInventory.postProductImport(
          client,
          businessId,
          businessInventory.prepareProductImport(
            businessId,
            key,
            input.replace("37,5", "40"),
            "supplies",
          ),
        ),
      ).rejects.toMatchObject({ status: 409 });
      await expect(
        businessInventory.postProductImport(
          client,
          businessId,
          businessInventory.prepareProductImport(
            businessId,
            key,
            input.replace("8,125", "8,126"),
            "supplies",
          ),
        ),
      ).rejects.toMatchObject({ status: 409 });
      const retryWithDuplicate = businessInventory.prepareProductImport(
        businessId,
        randomUUID(),
        input.replace("UNIT-A", "NEW"),
        "supplies",
      );
      await expect(
        businessInventory.postProductImport(
          client,
          businessId,
          retryWithDuplicate,
        ),
      ).rejects.toMatchObject({ status: 409 });
      const rows = await db.catalogProduct.findMany({
        where: { businessId },
        orderBy: { sku: "asc" },
      });
      expect(
        rows.map((p) => [
          p.sku,
          p.unit,
          p.packageNetQuantity?.toString() ?? null,
          p.stockQuantity.toString(),
          p.unitCost?.toString(),
          p.isPublic,
          p.b2bAvailable,
        ]),
      ).toEqual([
        ["NET-B", "G", "37.5", "120.625", "0.666667", false, false],
        ["UNIT-A", "UNIT", null, "4", "12.75", false, false],
      ]);
      expect(
        await db.inventoryMovement.count({
          where: { businessId, direction: "IN" },
        }),
      ).toBe(2);
      expect(
        await db.auditLog.count({
          where: { businessId, action: "INVENTORY_OPENING_IMPORT" },
        }),
      ).toBe(1);
      const brush = rows.find((row) => row.sku === "UNIT-A")!;
      const movement: businessInventory.ConfirmedStockMovement = {
        businessId,
        productId: brush.id,
        unit: "UNIT",
        expectedRevision: brush.revision,
        idempotencyKey: "web-stock:" + brush.id + ":" + brush.revision,
        direction: "IN",
        quantity: "1",
        reason: "Synthetic inventory count",
        expectedAfter: "5",
      };
      const verifyMove = () =>
        businessInventory.readStockMovementReceipt(
          client,
          businessId,
          movement,
        );
      await expect(verifyMove()).rejects.toMatchObject({ status: 404 });
      expect(
        await db.inventoryMovement.count({
          where: { businessId, productId: brush.id },
        }),
      ).toBe(1);
      const written = await businessInventory.postStockMovement(
        client,
        businessId,
        movement,
      );
      expect(await verifyMove()).toEqual(written);
      await expect(
        businessInventory.readStockMovementReceipt(client, businessId, {
          ...movement,
          reason: "Changed count",
        }),
      ).rejects.toMatchObject({ status: 404 });
      expect(
        await db.inventoryMovement.count({
          where: { businessId, productId: brush.id },
        }),
      ).toBe(2);
      const restarted = new MvpApiClient(await app.getUrl());
      await restarted.signIn("login", buyer.owner.email, password);
      const restored = await businessInventory.readMyStockProofs(
        restarted,
        businessId,
        buyer.owner.id,
      );
      expect(restored.items).toHaveLength(2);
      expect(restored.items[0]?.summary).toContain("UNIT-A · Giriş · 1 adet");
      expect(restored.items[1]?.summary).toContain("NET-B · 120,625 g");
      expect(restored.items[1]?.summary).toContain("UNIT-A · 4 adet");
      const mine = base + "/products/receipts/mine";
      const proofBody = JSON.stringify(await restarted.request(mine));
      expect(proofBody).not.toMatch(
        /unitCost|quantityCost|reason|price|requestHash|idempotencyKey|Synthetic inventory count/i,
      );
      await expect(vendor.request(mine)).rejects.toMatchObject({ status: 403 });
      await expect(visitor.request(mine)).rejects.toMatchObject({
        status: 403,
      });
      await expect(
        vendor.request(
          "/businesses/" +
            supplier.businessId +
            "/products/receipts/mine?after=" +
            restored.items[0]!.id,
        ),
      ).rejects.toMatchObject({ status: 404 });
      expect(await db.inventoryMovement.count({ where: { businessId } })).toBe(
        3,
      );
      const catalogPath = "/mvp/v1/catalog/" + businessId + "/products";
      expect(await visitor.request(catalogPath)).toMatchObject({ items: [] });
      expect(
        await visitor.request(
          catalogPath +
            "/selection?ids=" +
            one.map((item) => item.id).join(","),
        ),
      ).toMatchObject({ items: [] });
      return;
    }
    if (scenario === "cart") {
      const other = await db.user.create({
        data: {
          email: `other-${key}@example.test`,
          passwordHash,
          role: "CUSTOMER",
          customer: { create: {} },
        },
      });
      const second = new MvpApiClient(await app.getUrl());
      await second.signIn("login", other.email, password);
      const product = await db.catalogProduct.create({
        data: {
          businessId,
          sku: "LAST",
          name: "Mask",
          brand: "Synthetic Brand",
          modelName: "Mask model",
          seriesName: "Care",
          colorCode: "T-01",
          currency: "TRY",
          unit: "UNIT",
          price: "10",
          stockQuantity: "1",
          isPublic: true,
        },
      });
      const stockLeft = async () =>
        (
          await db.catalogProduct.findUniqueOrThrow({
            where: { id: product.id },
          })
        ).stockQuantity.toString();
      const path = base + "/product-orders";
      const selection = { serviceId, staffMemberId: staffId, locationId };
      const slots = await visitor.request<
        {
          startsAt: string;
          endsAt: string;
          quote: { price: string; currency: string };
        }[]
      >(base + "/availability?" + new URLSearchParams({ ...selection, date }));
      const slot = slots.find(
        (s) => Date.parse(s.startsAt) > Date.now() + 600000,
      )!;
      const checkoutRequestId = randomUUID();
      const reserve = (price: string, quantity = 1, expectedVariant?: string) =>
        visitor.request<{ id: string }>(base + "/appointments", "POST", {
          ...selection,
          checkoutRequestId,
          startsAt: slot.startsAt,
          bookForSelf: true,
          confirmedQuote: { ...slot.quote, endsAt: slot.endsAt },
          requestedProducts: [
            {
              productId: product.id,
              quantity,
              price,
              ...(expectedVariant !== undefined ? { expectedVariant } : {}),
            },
          ],
        });
      // Drive the same actions as ProductOrders. Drop a successful response only
      // after the HTTP server has committed the order.
      let drop = false;
      const mobile = new MvpApiClient(await app.getUrl(), async (url, init) => {
        const response = await fetch(url, init);
        if (
          drop &&
          response.ok &&
          init?.method === "POST" &&
          String(url).endsWith(path)
        ) {
          drop = false;
          await response.arrayBuffer();
          throw new Error("Lost receipt");
        }
        return response;
      });
      await mobile.signIn("login", customer.email, password);
      let state: productOrders.State = { cart: [] };
      let action: Promise<void> | undefined;
      const view = () =>
        productOrders
          .cards(
            {
              api: mobile,
              mode: "shop",
              onCheckoutSettled: () => {},
              businessId,
              busy: false,
              run: (fn) => (action = fn()),
            },
            state,
            (next) => {
              state = next;
            },
            () => randomUUID(),
          )
          .flatMap((c) => c.actions);
      async function click(label: string) {
        action = undefined;
        const button = view().find((a) => a.label === label);
        if (!button) throw new Error("Missing " + label);
        button.click();
        await action;
      }
      await click("Randevusuz ürün siparişi");
      await click("Sepete ekle");
      const old = state.cart[0]!;
      const variant = old.expectedVariant!;
      expect(variant).toMatch(/^[a-f0-9]{64}$/);
      expect(old.variantLabel).toContain("T-01");
      // Both customer checkout routes must reject a same-price identity change.
      await db.catalogProduct.update({
        where: { id: product.id },
        data: { colorCode: "T-02", revision: { increment: 1 } },
      });
      await expect(reserve(old.price, 1, variant)).rejects.toMatchObject({
        status: 409,
      });
      await expect(
        visitor.request(path, "POST", {
          requestId: randomUUID(),
          currency: "TRY",
          products: [
            {
              productId: product.id,
              quantity: 1,
              price: old.price,
              expectedVariant: variant,
            },
          ],
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(await stockLeft()).toBe("1");
      expect(await db.productOrder.count({ where: { businessId } })).toBe(0);
      expect(
        productOrders.productChange(
          old,
          await productOrders.refreshSelection(visitor, businessId, [old]),
        ),
      ).toBe("unavailable");
      await db.catalogProduct.update({
        where: { id: product.id },
        data: { colorCode: "T-01", revision: { increment: 1 } },
      });
      // Simulate a concurrent catalogue edit by the seller.
      await db.catalogProduct.update({
        where: { id: product.id },
        data: { price: "12.5", revision: { increment: 1 } },
      });
      await expect(reserve(old.price, 1, variant)).rejects.toMatchObject({
        status: 409,
      });
      const review = await productOrders.refreshSelection(visitor, businessId, [
        old,
      ]);
      expect(productOrders.productChange(old, review)).toMatchObject({
        id: product.id,
      });
      await click("Siparişi incele");
      await click("İşletmeden teslimi onayla");
      expect(view().some((a) => a.label === "Siparişi incele")).toBe(false);
      const price = review[0]!.price;
      await expect(reserve(price, 2, variant)).rejects.toMatchObject({
        status: 409,
      });
      const mixed = await reserve(price, 1, variant);
      expect(
        await db.appointment.findUniqueOrThrow({ where: { id: mixed.id } }),
      ).toMatchObject({
        businessId,
        serviceId,
        staffId,
        locationId,
        startsAt: new Date(slot.startsAt),
        requestedProducts: [
          {
            productId: product.id,
            price: "12.50",
            quantity: 1,
            expectedVariant: variant,
          },
        ],
      });
      expect(state.cart[0]!.price).toBe(old.price);
      await click("Yeni fiyatı kabul et");
      await click("Siparişi incele");
      drop = true;
      await click("İşletmeden teslimi onayla");
      expect(drop).toBe(false);
      const requestId = state.pending!;
      expect(requestId).toBeTruthy();
      // New installation: no cart, access token or request ID carried over.
      const reopened = new MvpApiClient(await app.getUrl());
      await reopened.signIn("login", customer.email, password);
      const page = await productOrders.readCheckoutReceipts(reopened);
      expect(page.items).toHaveLength(2);
      const saved = page.items.find((x) => x.kind === "pickup")!;
      const booking = page.items.find((x) => x.kind === "booking")!;
      expect(saved).toMatchObject({
        businessId,
        requestId,
        total: "12.50",
        status: "PENDING",
        products: [
          {
            productId: product.id,
            expectedVariant: variant,
            variantLabel: old.variantLabel,
          },
        ],
      });
      expect(booking).toMatchObject({
        id: mixed.id,
        businessId,
        staffId,
        locationId,
        serviceId,
        products: [
          {
            productId: product.id,
            price: "12.50",
            quantity: 1,
            expectedVariant: variant,
          },
        ],
      });
      expect(Date.parse(booking.startsAt)).toBe(Date.parse(slot.startsAt));
      expect(await productOrders.readCheckoutReceipts(second)).toEqual({
        items: [],
        more: false,
      });
      await expect(
        productOrders.readCheckoutReceipts(vendor),
      ).rejects.toMatchObject({ status: 403 });
      expect(await productOrders.acknowledgeCheckout(second, saved)).toBe(
        false,
      );
      expect(
        await productOrders.acknowledgeCheckout(reopened, {
          ...saved,
          businessId: supplier.businessId,
        }),
      ).toBe(false);
      await expect(
        reopened.request(path, "POST", {
          currency: "TRY",
          requestId: randomUUID(),
          rememberReceipt: true,
          products: [{ productId: product.id, price, quantity: 1 }],
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(await stockLeft()).toBe("1");
      expect(await productOrders.acknowledgeCheckout(reopened, booking)).toBe(
        true,
      );
      expect(await productOrders.acknowledgeCheckout(reopened, booking)).toBe(
        false,
      );
      await click("Aynı siparişi tekrar sorgula ve gönder");
      expect(state.cart).toEqual([]);
      const first = state.orders!.items[0]!;
      expect(await db.productOrder.count({ where: { businessId } })).toBe(1);
      const payload = {
        requestId,
        currency: "TRY",
        products: [
          {
            productId: product.id,
            price,
            quantity: 1,
            expectedVariant: variant,
          },
        ],
      };
      await expect(
        visitor.request(path, "POST", {
          ...payload,
          products: [{ ...payload.products[0], quantity: 2 }],
        }),
      ).rejects.toMatchObject({ status: 409 });
      expect(await second.request("/product-orders")).toMatchObject({
        items: [],
      });
      await expect(
        second.request(path + "/" + first.id + "/cancel", "POST"),
      ).rejects.toMatchObject({ status: 404 });
      await expect(vendor.request(path)).rejects.toMatchObject({ status: 403 });
      const rival = await second.request<{ id: string }>(path, "POST", {
        ...payload,
        requestId: randomUUID(),
      });
      expect(await stockLeft()).toBe("1");
      await client.request(financial + "/cash-shift", "POST", {
        amountMinor: "5000",
        currency: "TRY",
        requestId: randomUUID(),
      });
      const deliver = (id: string) =>
        client.request<{ ticketId: string }>(
          path + "/" + id + "/deliver",
          "POST",
        );
      await db.catalogProduct.update({
        where: { id: product.id },
        data: { colorCode: "T-02", revision: { increment: 1 } },
      });
      await expect(deliver(first.id)).rejects.toMatchObject({ status: 409 });
      expect(await stockLeft()).toBe("1");
      await db.catalogProduct.update({
        where: { id: product.id },
        data: { colorCode: "T-01", revision: { increment: 1 } },
      });
      const race = await Promise.allSettled([
        deliver(first.id),
        deliver(rival.id),
      ]);
      expect(race.filter((r) => r.status === "rejected")).toMatchObject([
        { reason: { status: 409 } },
      ]);
      const winner = race.find((r) => r.status === "fulfilled")!;
      const { ticketId } = winner.value;
      expect(ticketId).toBeTruthy();
      expect(await stockLeft()).toBe("0");
      const losing = race[0]!.status === "rejected" ? first : rival;
      expect(
        await client.request(path + "/" + losing.id + "/cancel", "POST"),
      ).toMatchObject({ status: "CANCELLED" });
      expect(await stockLeft()).toBe("0");
      expect(
        await productOrders.refreshSelection(visitor, businessId, [old]),
      ).toMatchObject([{ availability: "OUT_OF_STOCK" }]);
      await expect(
        visitor.request(path, "POST", { ...payload, requestId: randomUUID() }),
      ).rejects.toMatchObject({ status: 409 });
      const pay = {
        method: "POS",
        amountMinor: "1250",
        requestId: randomUUID(),
      };
      const collect = () =>
        client.request<{ id: string }>(
          financial + "/retail-tickets/" + ticketId + "/collection",
          "POST",
          pay,
        );
      const entry = await collect();
      expect((await collect()).id).toBe(entry.id);
      const refund = {
        requestId: randomUUID(),
        quantity: 1,
        restock: true,
        reason: "Synthetic return",
        allocations: [{ originalEntryId: entry.id, amountMinor: "1250" }],
      };
      const restore = () =>
        client.request<{ id: string }>(
          financial + "/tickets/" + ticketId + "/lines/1/returns",
          "POST",
          refund,
        );
      const receipt = await restore();
      expect(receipt).toMatchObject({ restocked: true, waivedMinor: "0" });
      expect((await restore()).id).toBe(receipt.id);
      expect(await stockLeft()).toBe("1");
      expect(
        (await productOrders.readCheckoutReceipts(reopened)).items,
      ).toMatchObject([
        {
          id: first.id,
          status: losing.id === first.id ? "CANCELLED" : "RETURNED",
        },
      ]);
      expect(await productOrders.acknowledgeCheckout(reopened, saved)).toBe(
        true,
      );
      expect(
        await reopened.request(path, "POST", {
          ...payload,
          rememberReceipt: true,
        }),
      ).toMatchObject({ id: first.id });
      expect(await productOrders.readCheckoutReceipts(reopened)).toEqual({
        items: [],
        more: false,
      });
      expect(await db.productOrder.count({ where: { businessId } })).toBe(2);
      return;
    }
    const originalWeek = await businessWeek.read(client, businessId);
    const proposed = businessWeek.edit(originalWeek, day.weekday - 1, {
      closeTime: "20:00",
    });
    const savedWeek = await businessWeek.save(client, businessId, proposed);
    expect(savedWeek.hours[day.weekday - 1]).toMatchObject({
      dayOfWeek,
      isOpen: true,
      closeTime: "20:00",
    });
    await expect(
      businessWeek.save(client, businessId, proposed),
    ).rejects.toMatchObject({ status: 409 });
    expect((await businessWeek.read(client, businessId)).expectedIds).toEqual(
      savedWeek.expectedIds,
    );
    const opening = businessInventory.prepareProductImport(
      businessId,
      randomUUID(),
      "CARE\tDay mask\t\t75\tTRY\tG\t180\t215\t0,20\tVARYANT\t\tSynthetic treatment\tSynthetic series",
    );
    const local = (
      await businessInventory.postProductImport(client, businessId, opening)
    )[0]!;
    const originalProduct = await db.catalogProduct.findUniqueOrThrow({
      where: { id: local.id },
    });
    await client.request(base + "/products/" + local.id, "PATCH", {
      expectedRevision: originalProduct.revision,
      brand: "Test dye brand",
      colorCode: "T-01",
    });
    const commission = "CI Staff\t20\tPilot opening";
    const plan = await salonImport.preview(
      client,
      businessId,
      "Komisyonlar",
      commission,
    );
    expect(plan.count).toBe(1);
    await salonImport.apply(client, businessId, plan);
    expect(
      (await salonImport.preview(client, businessId, "Komisyonlar", commission))
        .count,
    ).toBe(0);
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Komisyonlar",
        "CI Staff\t25\tRate change",
      ),
    ).rejects.toThrow();
    const shift = await client.request<{ id: string }>(
      financial + "/cash-shift",
      "POST",
      { amountMinor: "5000", currency: "TRY", requestId: randomUUID() },
    );
    const discovery = "/discovery/shared-service";
    const publication = await visitor.request<{
      professionals: { id: string; price: string; durationMinutes: number }[];
      locations: { id: string }[];
      service: { currency: string };
    }>(discovery + "?" + new URLSearchParams({ businessId, serviceId }));
    const expert = publication.professionals[0]!;
    const target = {
      businessId,
      serviceId,
      professionalId: expert.id,
      locationId: publication.locations[0]!.id,
    };
    const offer = await visitor.request<{ slots: { startsAt: string }[] }>(
      discovery + "/availability?" + new URLSearchParams({ ...target, date }),
    );
    const booking = await visitor.request<{ id: string; status: string }>(
      discovery + "/bookings",
      "POST",
      {
        ...target,
        startsAt: offer.slots.find(
          (slot) => Date.parse(slot.startsAt) > Date.now() + 10 * 60_000,
        )!.startsAt,
        expectedPrice: expert.price,
        expectedDurationMinutes: expert.durationMinutes,
        expectedCurrency: publication.service.currency,
        idempotencyKey: randomUUID(),
      },
    );
    expect(booking).toMatchObject({
      businessId,
      serviceId,
      professionalId: staffId,
      status: "PENDING",
    });
    const stock = async () =>
      (await businessInventory.readProducts(client, businessId)).items.find(
        (x) => x.id === local.id,
      )?.stockQuantity;
    expect(await stock()).toBe("215");
    const change = (id: string, status: string) =>
      client.request<{ status: string }>(
        base + "/appointments/" + id + "/status",
        "PATCH",
        { status },
      );
    expect((await change(booking.id, "CANCELLED")).status).toBe("CANCELLED");
    expect(await stock()).toBe("215");

    const importRows = async (
      sheet: "Hizmetler" | "Uzmanlık",
      input: string,
    ) => {
      const draft = await salonImport.preview(client, businessId, sheet, input);
      expect(draft.count).toBe(1);
      await salonImport.apply(client, businessId, draft);
      expect(
        (await salonImport.preview(client, businessId, sheet, input)).count,
      ).toBe(0);
    };
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Hizmetler",
        "Care\tCare\t30\t2\tEVET\t\tA\tNatural\t\tEVET",
      ),
    ).rejects.toThrow(/çakışıyor/);
    await importRows(
      "Hizmetler",
      "Care\tExtensions\t30\t2\tEVET\tMicro\tA\tNatural\t50 cm\tEVET",
    );
    const name = "Extensions · Micro · A · Natural · adet · 50 cm";
    await importRows("Uzmanlık", "CI Staff\t" + name);
    const model = await db.service.findFirstOrThrow({
      where: { businessId, name },
    });
    const selection = {
      serviceId: model.id,
      staffMemberId: staffId,
      locationId,
      serviceQuantities: "50",
    };
    const slots = await visitor.request<
      {
        startsAt: string;
        endsAt: string;
        quote: { price: string; currency: string };
      }[]
    >(base + "/availability?" + new URLSearchParams({ ...selection, date }));
    const slot = slots.find(
      (x) => Date.parse(x.startsAt) > Date.now() + 10 * 60_000,
    )!;
    expect(Number(slot.quote.price)).toBe(100);
    const reserve = () =>
      visitor.request<{ id: string }>(base + "/appointments", "POST", {
        ...selection,
        bookForSelf: true,
        startsAt: slot.startsAt,
        confirmedQuote: { ...slot.quote, endsAt: slot.endsAt },
      });
    const cancelled = await reserve();
    expect((await change(cancelled.id, "CANCELLED")).status).toBe("CANCELLED");
    const appointmentId = (await reserve()).id;
    expect(appointmentId).not.toBe(cancelled.id);
    expect(await stock()).toBe("215");

    for (const status of [
      "CONFIRMED",
      "CHECKED_IN",
      "IN_PROGRESS",
      "COMPLETED",
    ]) {
      const next = await client.request<{ status: string }>(
        base + "/appointments/" + appointmentId + "/status",
        "PATCH",
        { status },
      );
      expect(next.status).toBe(status);
    }
    const materials = base + "/appointments/" + appointmentId + "/materials";
    const operatorMaterials = materials + "/operator";
    const recipePath = base + "/products/service-material-recipes/" + model.id;
    const expectedVariant = JSON.stringify([
      "CARE",
      "G",
      "Test dye brand",
      "T-01",
    ]);
    const recipeDraft = {
      expectedRevision: 0,
      items: [{ productId: local.id, quantity: "55", expectedVariant }],
    };
    expect(await client.request(recipePath)).toMatchObject({
      revision: 0,
      items: [],
    });
    await expect(
      vendor.request(recipePath, "PUT", recipeDraft),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      client.request(recipePath, "PUT", {
        ...recipeDraft,
        items: [{ productId: source.id, quantity: "50", expectedVariant }],
      }),
    ).rejects.toMatchObject({ status: 404 });
    expect(await client.request(recipePath, "PUT", recipeDraft)).toMatchObject({
      businessId,
      serviceId: model.id,
      revision: 1,
      items: [
        {
          productId: local.id,
          quantity: "55",
          colorCode: "T-01",
          unit: "G",
          variantAvailable: true,
          productName: "Day mask",
          modelName: "Synthetic treatment",
          seriesName: "Synthetic series",
        },
      ],
    });
    await expect(
      client.request(recipePath, "PUT", recipeDraft),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      client.request(recipePath, "PUT", {
        expectedRevision: 1,
        items: [
          { productId: local.id, quantity: "50", expectedVariant: "stale" },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(
      await client.request(recipePath, "PUT", {
        expectedRevision: 1,
        items: [{ productId: local.id, quantity: "50", expectedVariant }],
      }),
    ).toMatchObject({
      revision: 2,
      items: [{ productId: local.id, quantity: "50" }],
    });
    expect(await stock()).toBe("215");
    await expect(
      visitor.request(operatorMaterials + "/suggestions/" + model.id),
    ).rejects.toMatchObject({ status: 403 });
    const materialPayload = {
      reason: "Day treatment",
      items: [{ serviceId: model.id, productId: local.id, quantity: "45" }],
    };
    await expect(visitor.request(operatorMaterials)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      visitor.request(operatorMaterials, "POST", materialPayload),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      visitor.request(operatorMaterials + "/preview", "POST", materialPayload),
    ).rejects.toMatchObject({ status: 403 });
    expect(await stock()).toBe("215");
    const sale = financial + "/appointments/" + appointmentId;
    const desk = "/ticket-desk/" + businessId;
    const issuePath = desk + "/appointments/" + appointmentId;
    await expect(visitor.request(desk + "/appointments")).rejects.toMatchObject(
      { status: 403 },
    );
    await expect(
      visitor.request(desk + "/operators", "POST", { email: customer.email }),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await client.request(desk + "/operators", "POST", {
        email: customer.email,
      }),
    ).toMatchObject({
      businessId,
      userId: customer.id,
      enabled: true,
    });
    expect(
      await db.businessMember.count({
        where: { businessId, userId: customer.id },
      }),
    ).toBe(0);
    expect(await visitor.request("/ticket-desk")).toMatchObject([
      { id: businessId },
    ]);
    await expect(
      visitor.request("/ticket-desk/" + supplier.businessId + "/appointments"),
    ).rejects.toMatchObject({ status: 403 });
    const entryPage = await visitor.request<{
      items: Record<string, unknown>[];
    }>(desk + "/appointments");
    const listedAppointment = entryPage.items.find(
      (row) => row.id === appointmentId,
    );
    expect(listedAppointment).toMatchObject({
      id: appointmentId,
      currency: "TRY",
    });
    expect(Object.keys(listedAppointment!).sort()).toEqual([
      "currency",
      "id",
      "label",
      "professional",
      "startsAt",
    ]);
    await expect(visitor.request(materials)).rejects.toMatchObject({
      status: 403,
    });
    await expect(visitor.request(base + "/products")).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      visitor.request(operatorMaterials.replace(appointmentId, cancelled.id)),
    ).rejects.toMatchObject({ status: 404 });
    const choices = await visitor.request<{ items: Record<string, unknown>[] }>(
      operatorMaterials + "/products?q=T-01",
    );
    const permitted = choices.items.find((row) => row.id === local.id);
    expect(permitted).toMatchObject({
      id: local.id,
      businessId,
      unit: "G",
      colorCode: "T-01",
      modelName: "Synthetic treatment",
      seriesName: "Synthetic series",
      lengthCm: null,
      stockQuantity: "215",
    });
    const variantChoices = await visitor.request<{
      items: Record<string, unknown>[];
    }>(operatorMaterials + "/products?q=Synthetic%20series");
    expect(variantChoices.items).toContainEqual(permitted);
    const materialBarcode = "0123456789012";
    const barcodeRows = await Promise.all(
      [
        { businessId, sku: materialBarcode },
        { businessId, sku: "X" + materialBarcode },
        { businessId: supplier.businessId, sku: materialBarcode },
      ].map((row) =>
        db.catalogProduct.create({
          data: {
            ...row,
            name: "Synthetic barcode",
            unit: "UNIT",
            stockQuantity: "2",
            price: "10",
            unitCost: "6",
            costCurrency: "TRY",
            currency: "TRY",
            isPublic: false,
          },
        }),
      ),
    );
    try {
      const scanPath = operatorMaterials + "/products?sku=" + materialBarcode;
      const found = await visitor.request<{
        items: Record<string, unknown>[];
        nextCursor: string | null;
      }>(scanPath);
      expect(found.nextCursor).toBeNull();
      expect(found.items).toHaveLength(1);
      expect(found.items[0]).toMatchObject({
        id: barcodeRows[0]!.id,
        businessId,
        sku: materialBarcode,
        stockQuantity: "2",
      });
      expect(found.items[0]).not.toHaveProperty("unitCost");
      expect(found.items[0]).not.toHaveProperty("price");
      await expect(vendor.request(scanPath)).rejects.toMatchObject({
        status: 403,
      });
      await expect(visitor.request(scanPath + "&q=GOLD")).rejects.toMatchObject(
        { status: 400 },
      );
      await expect(
        visitor.request(operatorMaterials + "/products?sku=0123456789013"),
      ).rejects.toMatchObject({ status: 400 });
    } finally {
      await db.catalogProduct.deleteMany({
        where: { id: { in: barcodeRows.map(({ id }) => id) } },
      });
    }
    expect(Object.keys(permitted!).sort()).toEqual(
      [
        "brand",
        "businessId",
        "colorCode",
        "id",
        "isActive",
        "lengthCm",
        "modelName",
        "name",
        "packageNetQuantity",
        "seriesName",
        "sku",
        "stockQuantity",
        "unit",
      ].sort(),
    );
    expect(await visitor.request(operatorMaterials)).toMatchObject({
      consumption: null,
    });
    await expect(visitor.request(recipePath)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      visitor.request(recipePath, "PUT", {
        ...recipeDraft,
        expectedRevision: 2,
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      visitor.request(operatorMaterials + "/suggestions/" + service.id),
    ).rejects.toMatchObject({ status: 409 });
    const suggested = await visitor.request<{
      items: { product: Record<string, unknown>; quantity: string }[];
    }>(operatorMaterials + "/suggestions/" + model.id);
    expect(suggested).toMatchObject({
      businessId,
      appointmentId,
      serviceId: model.id,
      revision: 2,
      items: [
        {
          quantity: "50",
          product: {
            id: local.id,
            unit: "G",
            stockQuantity: "215",
            modelName: "Synthetic treatment",
            seriesName: "Synthetic series",
          },
        },
      ],
    });
    expect(Object.keys(suggested.items[0]!.product).sort()).toEqual(
      Object.keys(permitted!).sort(),
    );
    expect(await stock()).toBe("215");
    await expect(
      visitor.request(operatorMaterials, "POST", {
        ...materialPayload,
        items: [{ serviceId: model.id, productId: local.id, quantity: "216" }],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await stock()).toBe("215");
    const initialPreview = await previewAppointmentMaterials(
      client,
      businessId,
      appointmentId,
      materialPayload,
    );
    expect(initialPreview).toMatchObject({
      products: [
        {
          productId: local.id,
          quantity: "45",
          stockBefore: "215",
          stockAfter: "170",
          unit: "G",
        },
      ],
      costPreview: {
        status: "AVAILABLE",
        currency: "TRY",
        totalMinor: "900",
        products: [{ productId: local.id, costMinor: "900" }],
      },
    });
    await expect(
      visitor.request(materials + "/preview", "POST", materialPayload),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      vendor.request(materials + "/preview", "POST", materialPayload),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      client.request(materials, "POST", {
        ...materialPayload,
        expectedProducts: initialPreview.expectedProducts.map((p) => ({
          ...p,
          expectedRevision: p.expectedRevision + 1,
        })),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await stock()).toBe("215");
    expect(await client.request(materials)).toMatchObject({
      consumption: null,
    });
    const operatorPreview = await previewAppointmentMaterials(
      visitor,
      businessId,
      appointmentId,
      materialPayload,
      true,
    );
    expect(operatorPreview).toMatchObject({
      products: [
        {
          productId: local.id,
          stockBefore: "215",
          stockAfter: "170",
          modelName: "Synthetic treatment",
          seriesName: "Synthetic series",
        },
      ],
      costPreview: undefined,
    });
    const rawOperatorPreview = await visitor.request<Record<string, unknown>>(
      operatorMaterials + "/preview",
      "POST",
      materialPayload,
    );
    expect(Object.keys(rawOperatorPreview).sort()).toEqual([
      "appointmentId",
      "businessId",
      "products",
    ]);
    await expect(
      vendor.request(operatorMaterials + "/preview", "POST", materialPayload),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      visitor.request(operatorMaterials + "/preview", "POST", {
        ...materialPayload,
        items: [{ serviceId: model.id, productId: source.id, quantity: "1" }],
      }),
    ).rejects.toMatchObject({ status: 404 });
    await expect(
      visitor.request(operatorMaterials, "POST", {
        ...materialPayload,
        expectedProducts: operatorPreview.expectedProducts.map((product) => ({
          ...product,
          expectedRevision: product.expectedRevision + 1,
        })),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await stock()).toBe("215");
    const boundOperatorPayload = {
      ...materialPayload,
      expectedProducts: operatorPreview.expectedProducts,
    };
    const recorded = await recordAppointmentMaterials(
      visitor,
      businessId,
      appointmentId,
      boundOperatorPayload,
      true,
    );
    expect(recorded.items[0]).toMatchObject({
      productId: local.id,
      quantity: "45",
      brand: "Test dye brand",
      colorCode: "T-01",
    });
    expect(
      await recordAppointmentMaterials(
        visitor,
        businessId,
        appointmentId,
        boundOperatorPayload,
        true,
      ),
    ).toEqual(recorded);
    expect(await stock()).toBe("170");
    await expect(
      visitor.request(operatorMaterials + "/preview", "POST", materialPayload),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visitor.request(operatorMaterials + "/suggestions/" + model.id),
    ).rejects.toMatchObject({ status: 409 });
    expect(await client.request(materials)).toMatchObject({
      consumption: { operationId: recorded.operationId },
    });
    const recentPath = base + "/products/movements/recent";
    const recent = await businessInventory.readRecentMovements(
      client,
      businessId,
    );
    expect(recent).toContainEqual(
      expect.objectContaining({
        id: recorded.items[0]!.movementId,
        labelSource: "CAPTURED",
        direction: "OUT",
        quantity: "45",
        quantityBefore: "215",
        quantityAfter: "170",
        product: {
          id: local.id,
          sku: local.sku,
          name: originalProduct.name,
          unit: "G",
          colorCode: "T-01",
        },
      }),
    );
    expect(JSON.stringify(await client.request(recentPath))).not.toMatch(
      /unitCost|costCurrency/,
    );
    await expect(visitor.request(recentPath)).rejects.toMatchObject({
      status: 403,
    });
    await expect(vendor.request(recentPath)).rejects.toMatchObject({
      status: 403,
    });
    const correctionPath = materials + "/correction-preview";
    const correctionInput = {
      expectedOperationId: recorded.operationId,
      items: [
        { movementId: recorded.items[0]!.movementId, quantity: "40.125" },
      ],
    };
    const correctionOperations = await db.inventoryOperation.count({
      where: { businessId },
    });
    const correctionMovements = await db.inventoryMovement.count({
      where: { businessId, appointmentId },
    });
    await expect(
      visitor.request(correctionPath, "POST", correctionInput),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      client.request(correctionPath, "POST", {
        ...correctionInput,
        expectedOperationId: local.id,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      vendor.request(correctionPath, "POST", correctionInput),
    ).rejects.toMatchObject({ status: 403 });
    const correction = await client.request(
      correctionPath,
      "POST",
      correctionInput,
    );
    expect(correction).toMatchObject({
      businessId,
      appointmentId,
      expectedOperationId: recorded.operationId,
      available: true,
      lines: [
        {
          productId: local.id,
          serviceId: model.id,
          before: "45",
          after: "40.125",
          direction: "IN",
          difference: "4.875",
        },
      ],
      products: [
        {
          productId: local.id,
          stockBefore: "170",
          stockAfter: "174.875",
          available: true,
        },
      ],
    });
    expect(JSON.stringify(correction)).not.toMatch(/unitCost|costCurrency/);
    expect(correction).toMatchObject({
      costPreview: {
        status: "AVAILABLE",
        currency: "TRY",
        minorUnit: 2,
        beforeMinor: "900",
        afterMinor: "803",
        deltaMinor: "-97",
        products: [
          { productId: local.id, beforeMinor: "900", afterMinor: "803" },
        ],
      },
    });
    expect(
      await client.request(correctionPath, "POST", {
        ...correctionInput,
        items: [{ movementId: recorded.items[0]!.movementId, quantity: "216" }],
      }),
    ).toMatchObject({
      available: false,
      products: [{ stockAfter: "-1", available: false }],
    });
    expect(await db.inventoryOperation.count({ where: { businessId } })).toBe(
      correctionOperations,
    );
    expect(
      await db.inventoryMovement.count({
        where: { businessId, appointmentId },
      }),
    ).toBe(correctionMovements);
    expect(await stock()).toBe("170");

    await expect(
      visitor.request(issuePath, "POST", {
        expectedCurrency: "TRY",
        discountPercent: 50,
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      visitor.request(issuePath, "POST", { expectedCurrency: "USD" }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      visitor.request(sale + "/ticket", "POST", {}),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      visitor.request(sale + "/collection", "POST", {
        method: "CASH",
        amountMinor: "10000",
        requestId: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      visitor.request(financial + "/cash-shift"),
    ).rejects.toMatchObject({ status: 403 });
    const lookup = desk + "/receipts?appointmentId=" + appointmentId;
    expect(await visitor.request(lookup)).toEqual({ businessId, items: [] });
    await expect(
      visitor.request("/ticket-desk/" + supplier.businessId + "/receipts"),
    ).rejects.toMatchObject({ status: 403 });
    const issueOperatorTicket = () =>
      visitor.request(issuePath, "POST", { expectedCurrency: "TRY" });
    const [operatorTicket, concurrentTicket] = await Promise.all([
      issueOperatorTicket(),
      issueOperatorTicket(),
    ]);
    expect(operatorTicket).toEqual({
      businessId,
      appointmentId,
      ticketId: expect.any(String),
    });
    expect(concurrentTicket).toEqual(operatorTicket);
    const proof = await visitor.request(lookup);
    expect(proof).toEqual({
      businessId,
      items: [
        {
          appointmentId,
          ticketId: (operatorTicket as { ticketId: string }).ticketId,
          createdAt: expect.any(String),
        },
      ],
    });
    expect(await visitor.request(desk + "/receipts")).toEqual(proof);
    expect(
      await visitor.request(desk + "/receipts?appointmentId=missing"),
    ).toEqual({ businessId, items: [] });
    expect(
      await db.appointmentTicket.count({
        where: { businessId, appointmentId },
      }),
    ).toBe(1);
    expect(
      await db.auditLog.count({
        where: {
          businessId,
          actorId: customer.id,
          action: "financial.operator_service_ticket_issued",
        },
      }),
    ).toBe(1);
    await expect(visitor.request(operatorMaterials)).rejects.toMatchObject({
      status: 404,
    });
    const sourceVisit = await db.appointment.findUniqueOrThrow({
      where: { id: appointmentId },
    });
    expect(sourceVisit.businessCustomerId).toBeTruthy();
    const profileId = sourceVisit.businessCustomerId!;
    const formulaPage = await readCustomerFormulas(
      client,
      businessId,
      profileId,
    );
    expect(formulaPage.items).toMatchObject([
      {
        appointmentId,
        staffName: "CI Staff",
        services: [
          {
            serviceId: model.id,
            items: [
              {
                productId: local.id,
                brand: "Test dye brand",
                colorCode: "T-01",
                quantity: "45",
              },
            ],
          },
        ],
      },
    ]);
    await expect(
      readCustomerFormulas(visitor, businessId, profileId),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      readCustomerFormulas(vendor, supplier.businessId, profileId),
    ).rejects.toMatchObject({ status: 404 });
    const nextVisit = await db.appointment.create({
      data: {
        businessId,
        businessCustomerId: profileId,
        serviceId: model.id,
        staffId,
        startsAt: new Date(sourceVisit.endsAt.getTime() + 3600000),
        endsAt: new Date(sourceVisit.endsAt.getTime() + 7200000),
        status: "COMPLETED",
        price: "100",
        currency: "TRY",
      },
    });
    try {
      const page = await readAppointmentFormulas(
        visitor,
        businessId,
        nextVisit.id,
        true,
      );
      expect(page.items).toMatchObject([{ appointmentId }]);
      const draft = () =>
        readFormulaDraft(
          visitor,
          businessId,
          nextVisit.id,
          appointmentId,
          model.id,
          true,
        );
      expect(await draft()).toMatchObject([
        {
          serviceId: model.id,
          quantity: "45",
          product: { id: local.id, colorCode: "T-01", stockQuantity: "170" },
        },
      ]);
      expect(await stock()).toBe("170");
      expect(
        await db.inventoryMovement.count({
          where: { businessId, appointmentId: nextVisit.id },
        }),
      ).toBe(0);
      const current = await db.catalogProduct.findUniqueOrThrow({
        where: { id: local.id },
      });
      await client.request(base + "/products/" + local.id, "PATCH", {
        expectedRevision: current.revision,
        colorCode: "T-02",
      });
      expect(await readCustomerFormulas(client, businessId, profileId)).toEqual(
        formulaPage,
      );
      await expect(draft()).rejects.toMatchObject({ status: 409 });
      await expect(
        client.request(correctionPath, "POST", correctionInput),
      ).rejects.toMatchObject({ status: 409 });
      expect(
        await businessInventory.readRecentMovements(client, businessId),
      ).toContainEqual(
        expect.objectContaining({
          id: recorded.items[0]!.movementId,
          labelSource: "CAPTURED",
          product: expect.objectContaining({ colorCode: "T-01" }),
        }),
      );
      const modified = await db.catalogProduct.findUniqueOrThrow({
        where: { id: local.id },
      });
      await client.request(base + "/products/" + local.id, "PATCH", {
        expectedRevision: modified.revision,
        colorCode: "T-01",
      });
      expect(await draft()).toMatchObject([
        { quantity: "45", product: { colorCode: "T-01" } },
      ]);
      expect(await stock()).toBe("170");
    } finally {
      await db.appointment.delete({ where: { id: nextVisit.id } });
    }
    const operators = await client.request<{
      items: { id: string; grantedAt: string }[];
    }>(desk + "/operators");
    const activeGrant = operators.items.find(
      (item) => item.id === customer.id,
    )!;
    const remove = (time: string) =>
      client.request(
        desk +
          "/operators/" +
          customer.id +
          "?grantedAt=" +
          encodeURIComponent(time),
        "DELETE",
      );
    await expect(remove("invalid")).rejects.toMatchObject({ status: 400 });
    await expect(
      remove(new Date(Date.parse(activeGrant.grantedAt) - 1).toISOString()),
    ).rejects.toMatchObject({ status: 409 });
    expect(await visitor.request(lookup)).toEqual(proof);
    await remove(activeGrant.grantedAt);
    await expect(
      visitor.request(operatorMaterials, "POST", materialPayload),
    ).rejects.toMatchObject({ status: 403 });
    await expect(issueOperatorTicket()).rejects.toMatchObject({ status: 403 });
    await expect(visitor.request(lookup)).rejects.toMatchObject({
      status: 403,
    });
    expect(await client.request(sale + "/ticket", "POST", {})).toMatchObject({
      ticket: {
        appointmentId,
        lines: [
          {
            kind: "SERVICE",
            referenceId: model.id,
            quantity: 50,
            unitAmountMinor: "200",
          },
        ],
      },
    });
    let cashId = "";
    for (const [method, amountMinor] of [
      ["CASH", "4000"],
      ["POS", "6000"],
    ] as const) {
      const entry = await client.request<{ id: string }>(
        sale + "/collection",
        "POST",
        { method, amountMinor, requestId: randomUUID() },
      );
      expect(entry).toMatchObject({ method, amountMinor, appointmentId });
      if (method === "CASH") cashId = entry.id;
    }
    expect(
      await client.request(
        financial +
          "/staff-performance/" +
          staffId +
          "/earnings/commission/" +
          appointmentId,
        "POST",
      ),
    ).toMatchObject({ staffId, appointmentId, amountMinor: "2000" });
    const contribution = async () =>
      (await businessInventory.readServiceContribution(client, businessId))
        .items[0];
    expect(await contribution()).toMatchObject({
      serviceId: model.id,
      gross: "10000",
      collected: "10000",
      materials: "900",
      commission: "2000",
      contribution: "7100",
      usage: [{ productId: local.id, quantity: "45", unit: "g" }],
    });
    // New rolling periods use the same exact ledger amounts and immutable
    // as-of time; a cursor must not be replayed for another period.
    for (const days of [1, 7] as const) {
      const report = await businessInventory.readServiceContribution(
        client,
        businessId,
        undefined,
        days,
      );
      expect(report.days).toBe(days);
      expect(Date.parse(report.until) - Date.parse(report.since)).toBe(
        days * 86400000,
      );
      expect(
        report.items.find((row) => row.serviceId === model.id),
      ).toMatchObject({
        contribution: "7100",
        materials: "900",
        commission: "2000",
      });
    }
    const contributionPath = `/businesses/${businessId}/products/service-contribution`;
    for (const unauthorized of [visitor, vendor]) {
      await expect(
        unauthorized.request(contributionPath + "?days=1"),
      ).rejects.toMatchObject({ status: 403 });
    }
    const cutoff = Date.now() - 1;
    const weeklyCursor = [businessId, cutoff, model.id, "TRY", 7].join(".");
    await expect(
      client.request(contributionPath + "?days=1&after=" + weeklyCursor),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.request(contributionPath + "?days=2"),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await client.request(contributionPath + "?days=7&after=" + weeklyCursor),
    ).toMatchObject({
      businessId,
      days: 7,
      until: new Date(cutoff).toISOString(),
    });
    // The intervening variant edits advanced the catalogue revision.
    // The preview must preserve the physical delta and use the current revision.
    const latestProduct = await db.catalogProduct.findUniqueOrThrow({
      where: { id: local.id },
      select: { revision: true },
    });
    expect(
      await client.request(correctionPath, "POST", correctionInput),
    ).toMatchObject({
      businessId,
      appointmentId,
      expectedOperationId: recorded.operationId,
      available: true,
      lines: [
        {
          productId: local.id,
          serviceId: model.id,
          before: "45",
          after: "40.125",
          direction: "IN",
          difference: "4.875",
        },
      ],
      products: [
        {
          productId: local.id,
          stockBefore: "170",
          stockAfter: "174.875",
          available: true,
          expectedRevision: latestProduct.revision,
        },
      ],
    });
    expect((await contribution())?.contribution).toBe("7100");
    expect(await stock()).toBe("170");
    const buyerScope = `/businesses/${businessId}/b2b`;
    const vendorScope = `/businesses/${supplier.businessId}/b2b`;
    const supplies = buyerScope + "/suppliers";
    const products = supplies + "/" + supplier.businessId + "/products";
    await db.catalogProduct.create({
      data: {
        businessId: supplier.businessId,
        sku: "CARE-BOX",
        name: "Day mask box",
        currency: "TRY",
        price: "400",
        unit: "UNIT",
        b2bAvailable: true,
      },
    });
    const query = "productQuery=Day+mask&productUnit=G";
    const listed = await client.request<{ items: { id: string }[] }>(
      supplies + "?" + query,
    );
    expect(listed.items).toContainEqual(
      expect.objectContaining({ id: supplier.businessId }),
    );
    const byVolume = await client.request<{ items: { id: string }[] }>(
      supplies + "?productQuery=Day+mask&productUnit=ML",
    );
    expect(byVolume.items).not.toContainEqual(
      expect.objectContaining({ id: supplier.businessId }),
    );
    const matches = await client.request<{
      items: { id: string; unit: string }[];
    }>(products + "?" + query);
    expect(matches.items).toEqual([
      expect.objectContaining({ id: source.id, unit: "G" }),
    ]);
    await expect(
      client.request(products + "?productUnit=KG"),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      (
        await businessInventory.readProducts(
          client,
          businessId,
          undefined,
          true,
        )
      ).items.map(({ id }) => id),
    ).toEqual([local.id]);
    const quote = await client.request<B2BQuote>(
      buyerScope + "/quotes",
      "POST",
      {
        supplierBusinessId: supplier.businessId,
        productId: source.id,
        quantity: "45",
        note: "",
        idempotencyKey: randomUUID(),
      },
    );
    const offered = await vendor.request<B2BQuote>(
      vendorScope + `/quotes/${quote.id}/reply`,
      "POST",
      {
        expectedRevision: quote.revision,
        action: "QUOTE",
        unitPrice: "3",
        currency: "TRY",
        note: "",
      },
    );

    const ordered = await recordAgreedPurchase(
      client,
      businessId,
      offered,
      local.id,
    );
    expect(await stock()).toBe("170");
    const delivery = await receivePurchase(
      client,
      businessId,
      ordered,
      "45",
      randomUUID(),
    );
    expect(delivery.receivedQuantity).toBe("45");
    expect(await stock()).toBe("215");
    expect((await contribution())?.contribution).toBe("7100");
    const refund = {
      originalEntryId: cashId,
      amountMinor: "500",
      reason: "Partial service refund",
      idempotencyKey: randomUUID(),
    };
    const refundCash = () =>
      client.request<{ id: string }>(financial + "/refunds", "POST", refund);
    const firstRefund = await refundCash();
    expect(firstRefund.id).toBeTruthy();
    expect((await refundCash()).id).toBe(firstRefund.id);
    expect(await stock()).toBe("215");
    const closed = await client.request(
      financial + "/cash-shift/" + shift.id + "/close",
      "POST",
      { countedMinor: "8500" },
    );
    expect(closed).toMatchObject({
      id: shift.id,
      openingMinor: "5000",
      countedClosingMinor: "8500",
      expectedClosingMinor: "8500",
      closingVarianceMinor: "0",
    });
    const expenses = financial + "/operating-expenses";
    const addExpense = (amountMinor: string) =>
      client.request<{ id: string }>(expenses, "POST", {
        day: date,
        amountMinor,
        category: "SUPPLIES",
        memo: "Synthetic store supplies",
        requestId: randomUUID(),
      });
    const reversed = await addExpense("2000");
    await addExpense("1250");
    await client.request(expenses + "/" + reversed.id + "/reverse", "POST", {
      memo: "Synthetic reversal",
      requestId: randomUUID(),
    });
    expect(
      await client.request(financial + "/daily-close?day=" + date),
    ).toMatchObject({
      day: date,
      shifts: [{ id: shift.id, closingVarianceMinor: "0" }],
      totals: [
        {
          currency: "TRY",
          collectedMinor: "10000",
          refundedMinor: "500",
          operatingExpenseMinor: "1250",
          personnel: { accruedMinor: "2000", unpaidMinor: "2000" },
          tenders: expect.arrayContaining([
            expect.objectContaining({ method: "CASH", collectedMinor: "4000" }),
            expect.objectContaining({ method: "POS", collectedMinor: "6000" }),
          ]),
        },
      ],
    });
    // Confirm the correction only after the original sale, commission, refund
    // and shift are posted. No correction may reopen or rewrite those ledgers.
    const confirmationPath = materials + "/corrections";
    const originalReceipt = await db.inventoryOperation.findUniqueOrThrow({
      where: { id: recorded.operationId },
    });
    const originalMovement = await db.inventoryMovement.findUniqueOrThrow({
      where: { id: recorded.items[0]!.movementId },
    });
    const earningBefore = await db.staffEarning.findMany({
      where: { businessId, appointmentId },
    });
    const financialBefore = await db.financialLedgerEntry.findMany({
      where: { businessId, sourceId: appointmentId },
      orderBy: { id: "asc" },
    });
    const beforeCorrection = await contribution();
    const productBefore = await db.catalogProduct.findUniqueOrThrow({
      where: { id: local.id },
    });
    // Catalogue price changes must not change the original captured unit cost.
    await db.catalogProduct.update({
      where: { id: local.id },
      data: { unitCost: "9.99", revision: { increment: 1 } },
    });
    const commandInput = {
      ...correctionInput,
      items: [{ movementId: originalMovement.id, quantity: "40" }],
    };
    const preview = await client.request<{
      products: { productId: string; expectedRevision: number }[];
    }>(correctionPath, "POST", commandInput);
    expect(preview).toMatchObject({
      costPreview: {
        status: "AVAILABLE",
        currency: "TRY",
        beforeMinor: "900",
        afterMinor: "800",
        deltaMinor: "-100",
      },
    });
    const commandCorrection = {
      ...commandInput,
      reason: "Synthetic weighing correction",
      expectedProducts: preview.products.map(
        ({ productId, expectedRevision }) => ({ productId, expectedRevision }),
      ),
    };
    await expect(
      visitor.request(confirmationPath, "POST", commandCorrection),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      vendor.request(confirmationPath, "POST", commandCorrection),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      client.request(confirmationPath, "POST", {
        ...commandCorrection,
        expectedProducts: [
          { productId: local.id, expectedRevision: productBefore.revision },
        ],
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await stock()).toBe("215");
    expect(
      await db.appointmentMaterialCorrection.count({
        where: { businessId, appointmentId },
      }),
    ).toBe(0);
    const pair = await Promise.all([
      client.request<{ operationId: string }>(
        confirmationPath,
        "POST",
        commandCorrection,
      ),
      client.request<{ operationId: string }>(
        confirmationPath,
        "POST",
        commandCorrection,
      ),
    ]);
    expect(pair[0]).toEqual(pair[1]);
    expect(pair[0]).toMatchObject({
      revision: 1,
      originalOperationId: recorded.operationId,
      lines: [{ direction: "IN", difference: "5", before: "45", after: "40" }],
    });
    expect(JSON.stringify(pair[0])).not.toMatch(/unitCost|costCurrency/);
    expect(await stock()).toBe("220");
    expect(
      await db.inventoryOperation.findUniqueOrThrow({
        where: { id: recorded.operationId },
      }),
    ).toEqual(originalReceipt);
    expect(
      await db.inventoryMovement.findUniqueOrThrow({
        where: { id: originalMovement.id },
      }),
    ).toEqual(originalMovement);
    const delta = await db.inventoryMovement.findMany({
      where: {
        businessId,
        appointmentId,
        originalMovementId: originalMovement.id,
      },
    });
    expect(delta).toHaveLength(1);
    expect(delta[0]).toMatchObject({
      direction: "IN",
      unitCost: originalMovement.unitCost,
      costCurrency: originalMovement.costCurrency,
      correctionOperationId: pair[0]!.operationId,
    });
    expect(delta[0]!.quantity.toString()).toBe("5");
    expect(
      await db.staffEarning.findMany({ where: { businessId, appointmentId } }),
    ).toEqual(earningBefore);
    expect(
      await db.financialLedgerEntry.findMany({
        where: { businessId, sourceId: appointmentId },
        orderBy: { id: "asc" },
      }),
    ).toEqual(financialBefore);
    expect(await contribution()).toMatchObject({
      collected: beforeCorrection?.collected,
      commission: "2000",
      materials: "800",
      usage: [{ productId: local.id, quantity: "40", unit: "g" }],
    });
    if (beforeCorrection?.contribution != null)
      expect((await contribution())?.contribution).toBe(
        String(BigInt(beforeCorrection.contribution) + 100n),
      );
    expect(await client.request(materials)).toMatchObject({
      consumption: {
        correctionRevision: 1,
        operationId: pair[0]!.operationId,
        items: [{ quantity: "40", originalQuantity: "45", colorCode: "T-01" }],
      },
    });
    expect(
      await readCustomerFormulas(client, businessId, profileId),
    ).toMatchObject({
      items: [
        {
          appointmentId,
          correctionRevision: 1,
          services: [
            {
              items: [
                { quantity: "40", originalQuantity: "45", colorCode: "T-01" },
              ],
            },
          ],
        },
      ],
    });
    expect(await client.request(confirmationPath)).toMatchObject({
      revision: 1,
      history: [
        {
          operationId: pair[0]!.operationId,
          actorId: buyer.owner.id,
          reason: commandCorrection.reason,
        },
      ],
    });
    await expect(
      client.request(confirmationPath, "POST", {
        ...commandCorrection,
        reason: "Different request",
      }),
    ).rejects.toMatchObject({ status: 409 });
    // Competing successors cannot both revise the same confirmed version.
    const nextInput = {
      expectedOperationId: pair[0]!.operationId,
      items: [{ movementId: originalMovement.id, quantity: "0" }],
    };
    const nextPreview = await client.request<{
      products: { productId: string; expectedRevision: number }[];
    }>(correctionPath, "POST", nextInput);
    const nextCommand = {
      ...nextInput,
      reason: "Synthetic recount",
      expectedProducts: nextPreview.products.map(
        ({ productId, expectedRevision }) => ({ productId, expectedRevision }),
      ),
    };
    const competing = await Promise.allSettled([
      client.request(confirmationPath, "POST", nextCommand),
      client.request(confirmationPath, "POST", {
        ...nextCommand,
        items: [{ movementId: originalMovement.id, quantity: "42" }],
      }),
    ]);
    expect(
      competing.filter((result) => result.status === "fulfilled"),
    ).toHaveLength(1);
    expect(
      competing.filter((result) => result.status === "rejected"),
    ).toMatchObject([{ reason: { status: 409 } }]);
    expect(
      await db.appointmentMaterialCorrection.count({
        where: { businessId, appointmentId },
      }),
    ).toBe(2);
    expect(
      await db.inventoryMovement.count({
        where: { businessId, appointmentId },
      }),
    ).toBe(3);
    expect(
      await db.staffEarning.findMany({ where: { businessId, appointmentId } }),
    ).toEqual(earningBefore);
    // Mixed products must either both change or leave the entire ledger and
    // both stock revisions untouched. The test uses only disposable fixtures.
    const mixedProducts = await Promise.all(
      ["A", "B"].map((letter) =>
        db.catalogProduct.create({
          data: {
            businessId,
            sku: "CORRECTION-" + letter,
            name: "Synthetic " + letter,
            unit: "G",
            stockQuantity: "20",
            price: "10",
            currency: "TRY",
          },
        }),
      ),
    );
    const mixedVisit = await db.appointment.create({
      data: {
        businessId,
        businessCustomerId: profileId,
        serviceId: model.id,
        staffId,
        status: "COMPLETED",
        startsAt: new Date(sourceVisit.endsAt.getTime() + 3600000),
        endsAt: new Date(sourceVisit.endsAt.getTime() + 7200000),
        price: "100",
        currency: "TRY",
      },
    });
    const mixedPath = base + "/appointments/" + mixedVisit.id + "/materials";
    const mixedPayload = {
      reason: "Synthetic initial materials",
      items: mixedProducts.map((product) => ({
        productId: product.id,
        serviceId: model.id,
        quantity: "5",
      })),
    };
    const initialMixedPreview = await previewAppointmentMaterials(
      client,
      businessId,
      mixedVisit.id,
      mixedPayload,
    );
    expect(initialMixedPreview.costPreview).toEqual({ status: "UNAVAILABLE" });
    // A real intervening catalogue revision invalidates the preview; neither
    // product may lose stock before the refreshed, atomic confirmation.
    await db.catalogProduct.update({
      where: { id: mixedProducts[0]!.id },
      data: { revision: { increment: 1 } },
    });
    await expect(
      client.request(mixedPath, "POST", {
        ...mixedPayload,
        expectedProducts: initialMixedPreview.expectedProducts,
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await client.request(mixedPath)).toMatchObject({
      consumption: null,
    });
    const refreshedMixedPreview = await previewAppointmentMaterials(
      client,
      businessId,
      mixedVisit.id,
      mixedPayload,
    );
    expect(refreshedMixedPreview.products.map((p) => p.stockBefore)).toEqual([
      "20",
      "20",
    ]);
    const boundMixedPayload = {
      ...mixedPayload,
      expectedProducts: refreshedMixedPreview.expectedProducts,
    };
    const mixedReceipt = await recordAppointmentMaterials(
      client,
      businessId,
      mixedVisit.id,
      boundMixedPayload,
    );
    expect(
      await recordAppointmentMaterials(
        client,
        businessId,
        mixedVisit.id,
        boundMixedPayload,
      ),
    ).toEqual(mixedReceipt);
    const mixedInput = {
      expectedOperationId: mixedReceipt.operationId,
      items: mixedReceipt.items.map((line) => ({
        movementId: line.movementId,
        quantity: "3",
      })),
    };
    const mixedPreview = await client.request<{
      products: { productId: string; expectedRevision: number }[];
    }>(mixedPath + "/correction-preview", "POST", mixedInput);
    expect(mixedPreview).toMatchObject({
      costPreview: { status: "UNAVAILABLE" },
    });
    const mixedCommand = {
      ...mixedInput,
      reason: "Synthetic multi-product correction",
      expectedProducts: mixedPreview.products.map(
        ({ productId, expectedRevision }) => ({ productId, expectedRevision }),
      ),
    };
    const mixedStock = () =>
      db.catalogProduct.findMany({
        where: {
          id: { in: mixedProducts.map((product) => product.id) },
          businessId,
        },
        select: { id: true, stockQuantity: true, revision: true },
        orderBy: { id: "asc" },
      });
    const mixedBefore = await mixedStock();
    const operationCount = await db.inventoryOperation.count({
      where: { businessId },
    });
    await expect(
      client.request(mixedPath + "/corrections", "POST", {
        ...mixedCommand,
        expectedProducts: mixedCommand.expectedProducts.map((product, i) =>
          i === 1
            ? { ...product, expectedRevision: product.expectedRevision - 1 }
            : product,
        ),
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(await mixedStock()).toEqual(mixedBefore);
    expect(await db.inventoryOperation.count({ where: { businessId } })).toBe(
      operationCount,
    );
    expect(
      await db.inventoryMovement.count({
        where: { businessId, appointmentId: mixedVisit.id },
      }),
    ).toBe(2);
    expect(
      await db.appointmentMaterialCorrection.count({
        where: { businessId, appointmentId: mixedVisit.id },
      }),
    ).toBe(0);
    expect(
      await client.request(mixedPath + "/corrections", "POST", mixedCommand),
    ).toMatchObject({
      revision: 1,
      lines: [
        { direction: "IN", difference: "2" },
        { direction: "IN", difference: "2" },
      ],
    });
    expect(
      (await mixedStock()).map((product) => product.stockQuantity.toString()),
    ).toEqual(["17", "17"]);
    expect(
      await db.inventoryMovement.count({
        where: { businessId, appointmentId: mixedVisit.id },
      }),
    ).toBe(4);
    // Three experts, 21 services each, two links already live.
    const extraServices = Array.from({ length: 19 }, (_, i) => "Care " + i);
    {
      const catalog = await salonImport.preview(
        client,
        businessId,
        "Hizmetler",
        extraServices.map((x) => "Care\t" + x + "\t30\t100\tEVET").join("\n"),
      );
      await salonImport.apply(client, businessId, catalog);
      const team = await salonImport.preview(
        client,
        businessId,
        "Personel",
        "Test\tOne\tCI One\tCI salon\tHAYIR\nTest\tTwo\tCI Two\tCI salon\tHAYIR",
      );
      await salonImport.apply(client, businessId, team);
      const input = ["CI Staff", "CI One", "CI Two"]
        .flatMap((person) =>
          ["Care", name, ...extraServices].map((x) => person + "\t" + x),
        )
        .join("\n");
      const preview = () =>
        salonImport.preview(client, businessId, "Uzmanlık", input);
      const plan = await preview();
      expect(plan.count).toBe(61);
      expect(plan.groups?.map((g) => g.items.length)).toEqual([21, 21, 21]);
      await salonImport.apply(client, businessId, plan);
      await expect(
        salonImport.apply(client, businessId, plan),
      ).rejects.toMatchObject({ status: 409 });
      expect((await preview()).count).toBe(0);
      expect(
        await db.staffProfileService.count({ where: { businessId } }),
      ).toBe(63);
    }
    // Existing local-format contact and an unrelated tenant with the same email.
    const phone = "05550000101";
    const email = "pilot-import@example.test";
    await db.businessCustomer.createMany({
      data: [
        { businessId, firstName: "Existing", lastName: "Client", phone },
        {
          businessId: supplier.businessId,
          firstName: "Other",
          lastName: "Client",
          email,
        },
      ],
    });
    const customers =
      "Existing\tClient\t+90 555 000 01 01\t\nNew\tClient\t\t" + email;
    const previewContacts = () =>
      salonImport.preview(client, businessId, "Müşteriler", customers);
    const contacts = await previewContacts();
    expect(contacts.count).toBe(1);
    expect(
      await db.businessCustomer.count({ where: { businessId, email } }),
    ).toBe(0);
    await expect(
      salonImport.preview(visitor, businessId, "Müşteriler", customers),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Müşteriler",
        "Different\tClient\t+905550000101\t",
      ),
    ).rejects.toThrow(/çakışma/);
    // Recovery verifies the exact atomic audit receipt. Before confirmation
    // there is no success proof, and other actors/tenants cannot claim it.
    expect(await salonImport.reconcile(client, businessId, contacts)).toBe(
      false,
    );
    await expect(
      salonImport.reconcile(visitor, businessId, contacts),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      await salonImport.reconcile(vendor, supplier.businessId, {
        ...contacts,
        businessId: supplier.businessId,
      }),
    ).toBe(false);
    const beforeImport = await salonImport.readImportHistory(
      client,
      businessId,
      "Müşteriler",
    );
    expect(beforeImport.items.some((x) => x.digest === contacts.digest)).toBe(
      false,
    );
    // Commit, then discard the response. Start a fresh client without the rows or digest.
    const lostImport = new MvpApiClient(
      await app.getUrl(),
      async (url, options) => {
        const response = await fetch(url, options);
        if (String(url).endsWith("/setup-import/confirm") && response.ok) {
          await response.text();
          throw new Error("Synthetic lost import response");
        }
        return response;
      },
    );
    await lostImport.signIn("login", buyer.owner.email, password);
    await expect(
      salonImport.apply(lostImport, businessId, contacts),
    ).rejects.toThrow("Synthetic lost import response");
    lostImport.clear();
    const freshImport = new MvpApiClient(await app.getUrl());
    await freshImport.signIn("login", buyer.owner.email, password);
    const received = await salonImport.readImportHistory(
      freshImport,
      businessId,
      "Müşteriler",
    );
    expect(received.items[0]).toEqual({
      digest: contacts.digest,
      createdAt: expect.any(String),
      count: 1,
      reviewed: 2,
    });
    expect(JSON.stringify(received)).not.toContain(email);
    expect(JSON.stringify(received)).not.toContain(phone);
    await expect(
      salonImport.readImportHistory(visitor, businessId, "Müşteriler"),
    ).rejects.toMatchObject({ status: 403 });
    expect(
      (
        await salonImport.readImportHistory(
          vendor,
          supplier.businessId,
          "Müşteriler",
        )
      ).items,
    ).toEqual([]);
    expect(
      await salonImport.reconcile(freshImport, businessId, {
        businessId,
        sheet: "Müşteriler",
        digest: received.items[0]!.digest,
        count: received.items[0]!.count,
      }),
    ).toBe(true);
    expect(await salonImport.reconcile(client, businessId, contacts)).toBe(
      true,
    );
    expect(
      await salonImport.reconcile(vendor, supplier.businessId, {
        ...contacts,
        businessId: supplier.businessId,
      }),
    ).toBe(false);
    expect(
      await db.auditLog.count({
        where: {
          businessId,
          actorId: buyer.owner.id,
          action: "salon.setup_import",
          correlationId: "salon-setup:" + contacts.digest,
          result: "SUCCEEDED",
        },
      }),
    ).toBe(1);
    expect(
      await db.businessCustomer.findFirstOrThrow({
        where: { businessId, email },
      }),
    ).toMatchObject({
      userCustomerId: null,
      marketingConsent: false,
      smsConsent: false,
      emailConsent: false,
    });
    expect((await previewContacts()).count).toBe(0);
    await expect(
      salonImport.apply(client, businessId, contacts),
    ).rejects.toMatchObject({ status: 409 });
    // Contactless CRM is explicit, tenant-scoped and never creates a user,
    // booking profile or marketing permission. Equal names are not identities.
    const crmOnly = "İsim\tSynthetic\t\t\tSADECE_CRM";
    await db.businessCustomer.create({
      data: {
        businessId: supplier.businessId,
        firstName: "İsim",
        lastName: "Synthetic",
      },
    });
    const previewCrm = () =>
      salonImport.preview(client, businessId, "Müşteriler", crmOnly);
    const crmPlan = await previewCrm();
    expect(crmPlan.count).toBe(1);
    expect(
      await db.businessCustomer.count({
        where: { businessId, source: "SALON_SETUP_CRM_ONLY" },
      }),
    ).toBe(0);
    await expect(
      salonImport.preview(visitor, businessId, "Müşteriler", crmOnly),
    ).rejects.toMatchObject({ status: 403 });
    await salonImport.apply(client, businessId, crmPlan);
    expect(
      await db.businessCustomer.findFirstOrThrow({
        where: { businessId, source: "SALON_SETUP_CRM_ONLY" },
      }),
    ).toMatchObject({
      firstName: "İsim",
      lastName: "Synthetic",
      phone: null,
      email: null,
      userCustomerId: null,
      bookingProfile: false,
      marketingConsent: false,
      smsConsent: false,
      emailConsent: false,
    });
    await expect(previewCrm()).rejects.toThrow(/çakışma/);
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Müşteriler",
        "isim\tSYNTHETIC\t\tnew@example.test",
      ),
    ).rejects.toThrow(/çakışma/);
    await expect(
      salonImport.apply(client, businessId, crmPlan),
    ).rejects.toMatchObject({ status: 409 });
    expect(await salonImport.reconcile(client, businessId, crmPlan)).toBe(true);
    expect(
      await db.businessCustomer.count({
        where: { businessId, source: "SALON_SETUP_CRM_ONLY" },
      }),
    ).toBe(1);
    // A contactless row must not merge into a contact-bearing card with the same name.
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Müşteriler",
        "Existing\tClient\t\t\tSADECE_CRM",
      ),
    ).rejects.toThrow(/çakışma/);
    // Full Salon opening: immutable source rows, not name/phone identities.
    const workbook = [
      salonImport.fullSalonHeaders.join("\t"),
      ...[
        ["Synthetic", "05550000101"],
        ["Synthetic", "+905550000101"],
        ["Existing Client", "05550000101"],
        ["Single", "-"],
        ["Synthetic Valid", "05550000222"],
      ].map(([name, phoneValue]) => {
        const cells = Array<string>(19).fill("-");
        cells[0] = name!;
        cells[5] = phoneValue!;
        cells[7] = "EVET";
        cells[17] = "123.45";
        return cells.join("\t");
      }),
    ].join("\n");
    const prepared = salonImport.prepareFullSalonClipboard(
      workbook,
      "a".repeat(64),
    );
    const sourceInput = prepared.batches[0]!.input;
    const sourceLines = sourceInput.split("\n");
    const sourceGroup1 = sourceLines.slice(0, 2).join("\n"),
      sourceGroup2 = sourceLines.slice(2).join("\n");
    const sourcePlan = await salonImport.preview(
      client,
      businessId,
      "Müşteriler",
      sourceGroup1,
    );
    expect(sourcePlan.count).toBe(2);
    await expect(
      salonImport.preview(visitor, businessId, "Müşteriler", sourceGroup1),
    ).rejects.toMatchObject({ status: 403 });
    await salonImport.apply(client, businessId, sourcePlan);
    expect(
      await salonImport.readFullSalonStatus(client, businessId),
    ).toMatchObject({ total: 5, imported: 2, missingRows: [3, 4, 5] });
    await expect(
      salonImport.apply(client, businessId, sourcePlan),
    ).rejects.toMatchObject({ status: 409 });
    await salonImport.apply(
      client,
      businessId,
      await salonImport.preview(client, businessId, "Müşteriler", sourceGroup2),
    );
    const reconciled = await salonImport.readFullSalonStatus(
      client,
      businessId,
    );
    expect(reconciled).toMatchObject({
      total: 5,
      imported: 5,
      active: 5,
      missingRows: [],
      contactReview: 3,
    });
    expect(
      await salonImport.readFullSalonStatus(vendor, supplier.businessId),
    ).toMatchObject({ total: 0, imported: 0 });
    await expect(
      salonImport.readFullSalonStatus(visitor, businessId),
    ).rejects.toMatchObject({ status: 403 });
    const preserved = await db.fullSalonCustomerSource.findMany({
      where: { businessId },
      include: { customer: true },
      orderBy: { rowNumber: "asc" },
    });
    expect(preserved).toHaveLength(5);
    expect(new Set(preserved.map((p) => p.customerId)).size).toBe(5);
    expect(preserved[0]).toMatchObject({
      originalPhone: "05550000101",
      customer: { firstName: "Synthetic", lastName: null, phone: null },
    });
    expect(preserved[1]).toMatchObject({
      originalPhone: "+905550000101",
      customer: { phone: null },
    });
    expect(preserved[2]).toMatchObject({ customer: { phone: null } });
    expect(preserved[3]).toMatchObject({
      customer: { firstName: "Single", lastName: null, phone: null },
    });
    expect(preserved[4]).toMatchObject({
      customer: { phone: "+905550000222" },
    });
    expect(
      preserved.every(
        (p) =>
          !p.customer.userCustomerId &&
          !p.customer.bookingProfile &&
          !p.customer.marketingConsent &&
          !p.customer.smsConsent &&
          !p.customer.emailConsent,
      ),
    ).toBe(true);
    expect(
      (await salonImport.preview(client, businessId, "Müşteriler", sourceInput))
        .count,
    ).toBe(0);
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Müşteriler",
        sourceInput.replace("a".repeat(64), "b".repeat(64)),
      ),
    ).rejects.toThrow(/Tekrarlanan veya farklı/);
    await expect(
      client.request(base + "/setup-import/preview", "POST", {
        sheet: "Müşteriler",
        input: sourceInput.replace("a".repeat(64), "b".repeat(64)),
      }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      salonImport.preview(
        client,
        businessId,
        "Müşteriler",
        sourceInput.replaceAll("a".repeat(64), "b".repeat(64)),
      ),
    ).rejects.toMatchObject({ status: 409 });
    const sourceSearch = await client.request<{ items: { id: string }[] }>(
      base + "/customers?search=5550000101",
    );
    expect(sourceSearch.items.map((p) => p.id)).toEqual(
      expect.arrayContaining(preserved.slice(0, 3).map((p) => p.customerId)),
    );
    const quick = await client.request<{ resultId: string }>(
      base + "/customers/confirmed",
      "POST",
      { requestId: randomUUID(), firstName: "ŞİĞÜL" },
    );
    const createdQuick = await db.businessCustomer.findUniqueOrThrow({
      where: { id: quick.resultId },
    });
    expect(createdQuick).toMatchObject({
      firstName: "ŞİĞÜL",
      lastName: null,
      phone: null,
      email: null,
      userCustomerId: null,
      marketingConsent: false,
    });
    const partialName = await client.request<{ items: { id: string }[] }>(
      base + "/customers?search=igul",
    );
    expect(partialName.items.map((item) => item.id)).toContain(quick.resultId);
    const priorGate = process.env.ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID;
    try {
      delete process.env.ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID;
      await expect(
        businessAppointments.readBookingCustomer(
          client,
          businessId,
          quick.resultId,
        ),
      ).rejects.toThrow(/izinli randevu/);
      process.env.ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID = businessId;
      const chosen = await businessAppointments.readBookingCustomer(
        client,
        businessId,
        quick.resultId,
      );
      expect(chosen.items[0]).toMatchObject({
        id: quick.resultId,
        accountKind: "CRM_ONLY",
      });
      const importedChosen = await businessAppointments.readBookingCustomer(
        client,
        businessId,
        preserved[3]!.customerId,
      );
      expect(importedChosen.items[0]).toMatchObject({
        id: preserved[3]!.customerId,
        accountKind: "CRM_ONLY",
      });
      await expect(
        businessAppointments.readBookingCustomer(
          visitor,
          businessId,
          quick.resultId,
        ),
      ).rejects.toMatchObject({ status: 403 });
      await expect(
        businessAppointments.readBookingCustomer(
          vendor,
          supplier.businessId,
          quick.resultId,
        ),
      ).rejects.toThrow(/izinli randevu/);
    } finally {
      if (priorGate === undefined)
        delete process.env.ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID;
      else process.env.ORZELL_OFFLINE_CRM_BOOKING_BUSINESS_ID = priorGate;
    }
    await expect(
      client.request(base + "/products/import", "POST", {
        idempotencyKey: randomUUID(),
        products: [
          {
            sku: "VARIANT-INVALID",
            name: "Synthetic invalid",
            price: "1",
            currency: "TRY",
            unit: "UNIT",
            lowStockThreshold: "0",
            lengthCm: "65-50",
          },
        ],
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(
      await db.catalogProduct.count({
        where: { businessId, sku: "VARIANT-INVALID" },
      }),
    ).toBe(0);
    // Confirmed net package quantity and measured partial contents. No real
    // costs, no inferred per-variant count and no fractional sealed packages.
    const pack = await client.request<{ ids: string[] }>(
      base + "/products/import",
      "POST",
      {
        idempotencyKey: randomUUID(),
        products: [
          {
            sku: "0123456789012",
            name: "Synthetic tube",
            modelName: "Synthetic model",
            seriesName: "Synthetic series",
            lengthCm: "50–65",
            price: "1",
            currency: "TRY",
            unit: "G",
            lowStockThreshold: "1",
            packageNetQuantity: "25",
          },
        ],
      },
    );
    const packId = pack.ids[0]!;
    expect(
      await db.catalogProduct.findUniqueOrThrow({ where: { id: packId } }),
    ).toMatchObject({
      businessId,
      modelName: "Synthetic model",
      seriesName: "Synthetic series",
      lengthCm: "50-65",
    });
    const barcode = "0123456789012";
    const lookupPath = base + "/products/lookup?sku=" + barcode;
    const barcodeLookup = await client.request<{
      product: Record<string, unknown>;
    }>(lookupPath);
    expect(barcodeLookup.product).toMatchObject({
      id: packId,
      sku: barcode,
      businessId,
      packageNetQuantity: "25",
    });
    expect(barcodeLookup.product).not.toHaveProperty("unitCost");
    expect(barcodeLookup.product).not.toHaveProperty("costCurrency");
    await expect(
      businessInventory.readProductBySku(vendor, supplier.businessId, barcode),
    ).resolves.toBeNull();
    await expect(visitor.request(lookupPath)).rejects.toMatchObject({
      status: 403,
    });
    await expect(
      client.request(base + "/products/lookup?sku=../invalid"),
    ).rejects.toMatchObject({ status: 400 });
    const path = base + "/products/" + packId + "/movements";
    const command = {
      expectedRevision: 0,
      idempotencyKey: randomUUID(),
      direction: "IN",
      quantity: "55.125",
      reason: "Measured synthetic packages",
      packaging: {
        netQuantity: "25",
        wholePackages: "2",
        looseQuantity: "5.125",
      },
    };
    await expect(
      client.request(path, "POST", { ...command, quantity: "55.124" }),
    ).rejects.toMatchObject({ status: 409 });
    const movement = await client.request(path, "POST", command);
    expect(movement).toMatchObject({
      quantityAfter: "55.125",
      packaging: command.packaging,
    });
    expect(await client.request(path, "POST", command)).toEqual(movement);
    await expect(
      businessInventory.readProductBySku(client, businessId, barcode),
    ).resolves.toMatchObject({
      id: packId,
      sku: barcode,
      stockQuantity: "55.125",
      revision: 1,
    });

    expect(await client.request(path + "/page")).toMatchObject({
      items: [
        {
          direction: "IN",
          quantityBefore: "0",
          quantityAfter: "55.125",
          actorId: buyer.owner.id,
          packaging: command.packaging,
        },
      ],
    });
    expect(
      await db.inventoryMovement.count({
        where: { businessId, productId: packId },
      }),
    ).toBe(1);
    // A late conflict on a second expert must roll back the first expert's
    // actual PostgreSQL hours AND audit row. Existing matching hours untouched.
    const batchStaff = await Promise.all(
      ["a", "b", "c"].map((letter) =>
        db.staff.create({
          data: {
            id: "batch-" + letter + "-" + key,
            businessId,
            firstName: "Synthetic",
            lastName: letter,
            displayName: "Batch " + letter,
          },
        }),
      ),
    );
    const [first, second, existing] = batchStaff;
    const tomorrow = day
      .plus({ days: 1 })
      .set({ hour: 10, minute: 0, second: 0, millisecond: 0 });
    const weekDay = [
      "MONDAY",
      "TUESDAY",
      "WEDNESDAY",
      "THURSDAY",
      "FRIDAY",
      "SATURDAY",
      "SUNDAY",
    ][tomorrow.weekday - 1] as DayOfWeek;
    const scheduleHour = {
      dayOfWeek: weekDay,
      startTime: "12:00",
      endTime: "20:00",
      isActive: true,
    };
    const unchanged = await db.staffWorkingHour.create({
      data: { ...scheduleHour, businessId, staffId: existing!.id },
    });
    const blocking = await db.appointment.create({
      data: {
        businessId,
        businessCustomerId: profileId,
        serviceId: service.id,
        staffId: second!.id,
        startsAt: tomorrow.toJSDate(),
        endsAt: tomorrow.plus({ minutes: 30 }).toJSDate(),
        status: "CONFIRMED",
        price: "100",
        currency: "TRY",
      },
    });
    const batchPath = base + "/staff-schedule/import/confirm";
    const entries = await Promise.all(
      batchStaff.map(async (staff) => ({
        staffId: staff.id,
        expectedRevision: (
          await client.request<{ revision: string }>(
            base + "/staff/" + staff.id + "/schedule/confirmed",
          )
        ).revision,
        hours: [scheduleHour],
      })),
    );
    const hoursCount = () =>
      db.staffWorkingHour.count({
        where: { businessId, staffId: { in: [first!.id, second!.id] } },
      });
    const auditCount = () =>
      db.auditLog.count({
        where: {
          businessId,
          action: "STAFF_HOURS_CONFIRMED",
          resourceId: { in: [first!.id, second!.id, existing!.id] },
        },
      });
    const batchCommand = { expectedCount: 2, entries };
    await expect(
      vendor.request(batchPath, "POST", batchCommand),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      client.request(batchPath, "POST", batchCommand),
    ).rejects.toMatchObject({ status: 409 });
    expect(await hoursCount()).toBe(0);
    expect(await auditCount()).toBe(0);
    await db.appointment.delete({ where: { id: blocking.id } });
    expect(await client.request(batchPath, "POST", batchCommand)).toMatchObject(
      {
        businessId,
        count: 2,
        schedules: expect.arrayContaining([
          expect.objectContaining({
            staffId: first!.id,
            hours: [expect.objectContaining(scheduleHour)],
          }),
          expect.objectContaining({
            staffId: second!.id,
            hours: [expect.objectContaining(scheduleHour)],
          }),
          expect.objectContaining({
            staffId: existing!.id,
            hours: [
              expect.objectContaining({ id: unchanged.id, ...scheduleHour }),
            ],
          }),
        ]),
      },
    );
    expect(await hoursCount()).toBe(2);
    expect(await auditCount()).toBe(2);
    await expect(
      client.request(batchPath, "POST", batchCommand),
    ).rejects.toMatchObject({ status: 409 });
    expect(await hoursCount()).toBe(2);
    expect(await auditCount()).toBe(2);
    // Synthetic mixed-unit formula. Similar names must not merge different colours.
    {
      const visit = await db.appointment.create({
        data: {
          businessId,
          businessCustomerId: profileId,
          serviceId: model.id,
          staffId,
          status: "COMPLETED",
          startsAt: new Date(mixedVisit.endsAt.getTime() + 3600000),
          endsAt: new Date(mixedVisit.endsAt.getTime() + 7200000),
          price: "1000",
          currency: "TRY",
        },
      });
      const path = base + "/appointments/" + visit.id + "/materials";
      const quantities = ["200", "185", "60", "25"];
      const products = await Promise.all(
        quantities.map((_, i) =>
          db.catalogProduct.create({
            data: {
              businessId,
              sku: "MIX-" + i,
              name: i < 2 ? "Supply " + i : "Test tint",
              brand: "Synthetic " + i,
              colorCode: i < 2 ? null : "T-0" + i,
              unit: i === 0 ? "UNIT" : "G",
              stockQuantity: "300",
              price: "10",
              currency: "TRY",
              unitCost: String(i + 1),
              costCurrency: "TRY",
            },
          }),
        ),
      );
      const payload = {
        reason: "Synthetic mixed formula",
        items: products.map((p, i) => ({
          productId: p.id,
          serviceId: model.id,
          quantity: quantities[i]!,
        })),
      };
      const estimate = await previewAppointmentMaterials(
        client,
        businessId,
        visit.id,
        payload,
      );
      expect(estimate.costPreview).toMatchObject({
        status: "AVAILABLE",
        totalMinor: "85000",
      });
      const receipt = await recordAppointmentMaterials(
        client,
        businessId,
        visit.id,
        { ...payload, expectedProducts: estimate.expectedProducts },
      );
      const tint = receipt.items.find(
        (line) => line.productId === products[3]!.id,
      )!;
      expect(tint).toMatchObject({
        brand: "Synthetic 3",
        colorCode: "T-03",
        quantity: "25",
      });
      const change = {
        expectedOperationId: receipt.operationId,
        items: [{ movementId: tint.movementId, quantity: "20" }],
      };
      const check = await client.request<{
        products: { productId: string; expectedRevision: number }[];
      }>(path + "/correction-preview", "POST", change);
      expect(check).toMatchObject({
        costPreview: { status: "AVAILABLE", deltaMinor: "-2000" },
      });
      const correct = () =>
        client.request(path + "/corrections", "POST", {
          ...change,
          reason: "Synthetic weight adjustment",
          expectedProducts: check.products.map(
            ({ productId, expectedRevision }) => ({
              productId,
              expectedRevision,
            }),
          ),
        });
      const corrected = await correct();
      expect(await correct()).toEqual(corrected);
      expect(await client.request(path)).toMatchObject({
        consumption: {
          correctionRevision: 1,
          items: expect.arrayContaining([
            expect.objectContaining({ colorCode: "T-02", quantity: "60" }),
            expect.objectContaining({
              colorCode: "T-03",
              quantity: "20",
              originalQuantity: "25",
            }),
          ]),
        },
      });
      const stocks = await db.catalogProduct.findMany({
        where: { businessId, id: { in: products.map((p) => p.id) } },
        orderBy: { sku: "asc" },
      });
      expect(stocks.map((p) => p.stockQuantity.toString())).toEqual([
        "100",
        "115",
        "240",
        "280",
      ]);
      expect(
        await db.inventoryMovement.count({
          where: { businessId, appointmentId: visit.id },
        }),
      ).toBe(5);
      // Probe the actual four-product receipt, without touching the signed restore reference.
      const sql = readFileSync(
        resolve(
          process.cwd(),
          "../../infra/operations/recovery-materials-check.sql",
        ),
        "utf8",
      );
      await db.$transaction(async (tx) => {
        const clean = {
          full_visibility: true,
          revision_chain: true,
          movement_costs: true,
        };
        const result = await tx.$queryRawUnsafe<Record<string, boolean>[]>(sql);
        expect(result).toHaveLength(1);
        expect(Object.keys(result[0]!).sort()).toEqual(
          Object.keys(clean).sort(),
        );
        for (const [name, filter] of [
          ["Appointment", "id"],
          ["AppointmentMaterialCorrection", '"appointmentId"'],
          ["InventoryMovement", '"appointmentId"'],
          ["InventoryOperation", "response->>'appointmentId'"],
        ] as const) {
          await tx.$executeRawUnsafe(
            `CREATE TEMP TABLE "${name}" ON COMMIT DROP AS SELECT * FROM public."${name}" WHERE ${filter}=$1`,
            visit.id,
          );
        }
        const probe = () =>
          tx.$queryRawUnsafe(sql.replaceAll('public."', 'pg_temp."'));
        expect(await probe()).toEqual([clean]);
        for (const [statement, flags] of [
          [
            `UPDATE pg_temp."InventoryMovement" SET "unitCost"="unitCost"+0.000001 WHERE "originalMovementId" IS NOT NULL`,
            { movement_costs: false },
          ],
          [
            `UPDATE pg_temp."InventoryMovement" SET "businessId"='foreign' WHERE "originalMovementId" IS NOT NULL`,
            { movement_costs: false, revision_chain: false },
          ],
          [
            `UPDATE pg_temp."AppointmentMaterialCorrection" SET "previousOperationId"='broken'`,
            { revision_chain: false },
          ],
          [
            `DELETE FROM pg_temp."InventoryMovement" WHERE "originalMovementId" IS NOT NULL`,
            { revision_chain: false },
          ],
        ] as const) {
          await tx.$executeRawUnsafe("SAVEPOINT mutation");
          expect(await tx.$executeRawUnsafe(statement)).toBe(1);
          expect(await probe()).toEqual([{ ...clean, ...flags }]);
          await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT mutation");
        }
      });
    }
    // An owner may still have yesterday's preview open after another
    // terminal has opened and closed a whole shift.
    const journalPath = financial + "/cash-recovery";
    const stageOpening = (lastClosedId: string | null) =>
      client.request<{ id: string }>(journalPath, "POST", {
        requestId: randomUUID(),
        command: { kind: "open", amountMinor: "8500", lastClosedId },
      });
    const executeOpening = (id: string) =>
      client.request(journalPath + "/" + id + "/execute", "POST");
    const staleOpening = await stageOpening(null);
    await expect(executeOpening(staleOpening.id)).rejects.toMatchObject({
      status: 409,
    });
    expect(
      await db.cashShift.count({
        where: { businessId, openBusinessId: businessId },
      }),
    ).toBe(0);
    expect(await client.request(journalPath)).toMatchObject({
      operation: { id: staleOpening.id, status: "PREPARED" },
    });
    await client.request(
      journalPath + "/" + staleOpening.id + "/cancel",
      "POST",
    );
    const nextOpening = await stageOpening(shift.id);
    const [nextReceipt, concurrentOpening] = await Promise.all([
      executeOpening(nextOpening.id),
      executeOpening(nextOpening.id),
    ]);
    expect(concurrentOpening).toEqual(nextReceipt);
    expect(nextReceipt).toMatchObject({ status: "COMPLETED" });
    expect(await executeOpening(nextOpening.id)).toEqual(nextReceipt);
    expect(
      await db.cashShift.count({
        where: { businessId, openBusinessId: businessId, openingMinor: 8500n },
      }),
    ).toBe(1);
  } finally {
    await app?.close();
    vi.unstubAllEnvs();
  }
}
