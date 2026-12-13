import { NestFactory } from "@nestjs/core";
import { DatabaseModule } from "../database/database.module.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";

async function main() {
  const businessId = process.env.ORZELL_WHATSAPP_PILOT_BUSINESS_ID;
  if (
    process.env.ORZELL_WHATSAPP_INBOX_PURGE_ENABLED !== "true" ||
    !businessId ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(businessId)
  )
    throw new Error("WHATSAPP_INBOX_PURGE_DISABLED");

  const app = await NestFactory.createApplicationContext(DatabaseModule);
  try {
    const db = app.get<PrismaService>(PRISMA_SERVICE);
    await db.$executeRaw`
      DELETE FROM "WhatsAppInboxMessage" WHERE "id" IN (
        SELECT "id" FROM "WhatsAppInboxMessage"
        WHERE "businessId" = ${businessId} AND "expiresAt" <= CURRENT_TIMESTAMP
        ORDER BY "expiresAt" ASC LIMIT 500
        FOR UPDATE SKIP LOCKED
      )
    `;
  } finally {
    await app.close();
  }
}

void main().catch(() => {
  console.error("WhatsApp inbox retention job failed");
  process.exitCode = 1;
});
