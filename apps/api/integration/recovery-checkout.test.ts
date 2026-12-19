import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { afterAll, expect, it } from "vitest";
const databaseUrl = process.env.STAGE32_TEST_DATABASE_URL;
if (
  databaseUrl !==
    "postgresql://postgres:postgres@localhost:5432/beauty_platform_ci?schema=public" ||
  process.env.DATABASE_URL !== databaseUrl
)
  throw new Error("Checkout check requires disposable CI PostgreSQL");
const db = new PrismaClient({ datasourceUrl: databaseUrl });
afterAll(() => db.$disconnect());
it("detects crossed receipts, missing replay protection and inconsistent restored deliveries", async () => {
  const sql = readFileSync(
    resolve(
      process.cwd(),
      "../../infra/operations/recovery-checkout-check.sql",
    ),
    "utf8",
  );
  const clean = {
    full_visibility: true,
    receipt_scope: true,
    delivery_lines: true,
    pickup_links: true,
  };
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRawUnsafe<Record<string, boolean>[]>(sql);
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0]!).sort()).toEqual(Object.keys(clean).sort());
    // Temporary projections inherit real types but allow isolated corruption probes.
    const key = (kind: string) =>
      "checkout:" +
      createHash("sha256")
        .update(JSON.stringify(["u", kind]))
        .digest("hex");
    const pickupHash = createHash("sha256")
      .update(JSON.stringify(["u", "b", "pickup", "request"]))
      .digest("hex");
    const basket = JSON.stringify([
      {
        productId: "p",
        name: "Sample",
        quantity: 2,
        price: "1.25",
        currency: "TRY",
      },
    ]);
    const cases = [
      ["Customer", 'id,"userId"', "('c','u')"],
      ["Appointment", 'id,"businessId","customerId"', "('a','b','c')"],
      [
        "CrmCreateReceipt",
        'key,"businessId","actorId",operation,"requestHash","resultId"',
        `('${key("booking")}','b','u','CUSTOMER_BOOKING_PENDING','h','a'),('self-booking:h','b','u','CUSTOMER_BOOKING_KEY','h','a'),('${key("pickup")}','b','u','CUSTOMER_PICKUP_PENDING','${pickupHash}','o')`,
      ],
      [
        "ProductOrder",
        'id,"businessId","userId","ticketId",currency,status,products,"requestId"',
        `('o','b','u','t','TRY','DELIVERED','${basket}','request'),('pending','b','u',NULL,'TRY','PENDING','${basket}','next'),('cancelled','b','u',NULL,'TRY','CANCELLED','${basket}','last')`,
      ],
      [
        "AppointmentTicket",
        'id,"businessId","appointmentId","retailRequestId",currency',
        "('t','b',NULL,'pickup_o','TRY')",
      ],
      [
        "AppointmentTicketLine",
        '"ticketId",position,kind,"referenceId",quantity,"unitAmountMinor"',
        "('t',1,'PRODUCT','p',2,125)",
      ],
      ["TicketLineReturn", '"ticketId",position,quantity', "('t',1,2)"],
    ] as const;
    for (const [table, columns, values] of cases) {
      await tx.$executeRawUnsafe(
        `CREATE TEMP TABLE "${table}" ON COMMIT DROP AS SELECT ${columns} FROM public."${table}" WITH NO DATA`,
      );
      await tx.$executeRawUnsafe(
        `INSERT INTO pg_temp."${table}" VALUES ${values}`,
      );
    }
    const check = () =>
      tx.$queryRawUnsafe(sql.replaceAll('public."', 'pg_temp."'));
    expect(await check()).toEqual([clean]);
    for (const [probe, changes] of [
      [
        `UPDATE pg_temp."ProductOrder" SET "requestId"='other' WHERE id='o'`,
        { receipt_scope: false },
      ],
      [
        `UPDATE pg_temp."ProductOrder" SET products=jsonb_set(products,'{0,price}','"0.00"') WHERE id='pending'`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."ProductOrder" SET products=jsonb_set(products,'{0,quantity}','"2"') WHERE id='pending'`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."ProductOrder" SET products=jsonb_set(products,'{0,currency}','"USD"') WHERE id='cancelled'`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."TicketLineReturn" SET quantity=-1`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."TicketLineReturn" SET position=9`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."CrmCreateReceipt" SET key='corrupt' WHERE operation='CUSTOMER_PICKUP_PENDING'`,
        { receipt_scope: false },
      ],
      [
        `UPDATE pg_temp."ProductOrder" SET products='[{"productId":"p","quantity":2,"price":"bad"}]'`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."Customer" SET "userId"='other'`,
        { receipt_scope: false },
      ],
      [
        `UPDATE pg_temp."CrmCreateReceipt" SET "businessId"='other' WHERE operation='CUSTOMER_PICKUP_PENDING'`,
        { receipt_scope: false },
      ],
      [
        `DELETE FROM pg_temp."CrmCreateReceipt" WHERE key='self-booking:h'`,
        { receipt_scope: false },
      ],
      [
        `UPDATE pg_temp."AppointmentTicketLine" SET "unitAmountMinor"=126`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."TicketLineReturn" SET quantity=3`,
        { delivery_lines: false },
      ],
      [
        `UPDATE pg_temp."ProductOrder" SET status='CANCELLED'`,
        { delivery_lines: false, pickup_links: false },
      ],
    ] as const) {
      await tx.$executeRawUnsafe("SAVEPOINT probe");
      await tx.$executeRawUnsafe(probe);
      expect(await check()).toEqual([{ ...clean, ...changes }]);
      await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT probe");
    }
    await tx.$executeRawUnsafe(
      `DELETE FROM pg_temp."CrmCreateReceipt" WHERE operation LIKE '%PENDING'`,
    );
    expect(await check()).toEqual([clean]);
  });
});
