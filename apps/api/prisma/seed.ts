import { BusinessRole, PrismaClient, UserRole } from "@prisma/client";
import { compare, hash } from "bcryptjs";

async function main() {
  const database = new URL(process.env.DATABASE_URL ?? "");
  const acceptance = database.pathname === "/orzell_1242";
  const acceptancePassword = process.env.ORZELL_DEMO_PASSWORD;
  if (
    (acceptance || acceptancePassword !== undefined) &&
    (!acceptance ||
      database.hostname !== "127.0.0.1" ||
      database.username !== "orzell_local" ||
      database.port !== "5432" ||
      process.env.NODE_ENV === "production" ||
      !acceptancePassword ||
      Buffer.byteLength(acceptancePassword) < 16 ||
      Buffer.byteLength(acceptancePassword) > 72)
  ) {
    throw new Error(
      "Acceptance seed requires the local orzell_1242 database and a 16–72 byte demo password.",
    );
  }

  const password = acceptancePassword ?? "Local-development-only-1!";
  const passwordHash = await hash(password, 12);
  const prisma = new PrismaClient();
  try {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { email: "owner@example.invalid" },
        update: {},
        create: {
          email: "owner@example.invalid",
          passwordHash,
          role: UserRole.BUSINESS_OWNER,
        },
      });
      if (
        acceptance &&
        (user.role !== UserRole.BUSINESS_OWNER ||
          !(await compare(password, user.passwordHash)))
      ) {
        throw new Error(
          "The existing demo account has different credentials or role.",
        );
      }
      const business = await tx.business.upsert({
        where: { id: "demo-business" },
        update: {},
        create: {
          id: "demo-business",
          name: "Demo Studio",
          slug: "demo-studio",
        },
      });
      await tx.businessMember.upsert({
        where: {
          userId_businessId: { userId: user.id, businessId: business.id },
        },
        update: {},
        create: {
          userId: user.id,
          businessId: business.id,
          role: BusinessRole.BUSINESS_OWNER,
        },
      });
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Demo seed failed.");
  process.exitCode = 1;
});
