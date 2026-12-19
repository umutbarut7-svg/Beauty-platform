import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../database/prisma.service.js";
// Turkish dotted/dotless I and accented Turkish letters match the same search
// term. Normalization is search-only; original CRM names are never changed.
export function foldCrmName(value: string) {
  return value
    .normalize("NFC")
    .replace(
      /[IİıÇçĞğÖöŞşÜü]/g,
      (ch) => "iiiccggoossuu"["IİıÇçĞğÖöŞşÜü".indexOf(ch)]!,
    )
    .toLowerCase();
}
export async function crmNameMatchIds(
  db: Pick<PrismaService, "$queryRaw">,
  businessId: string,
  search: string,
  archived = false,
) {
  if (!/\p{L}/u.test(search) || search.includes("@")) return [];
  const terms = foldCrmName(search).trim().split(/\s+/).filter(Boolean);
  // Parameterized strpos treats '%' and '_' literally, and matches every
  // name fragment across first/last names in either order. Tenant and active
  // state bound the lookup; oversized broad queries require refinement.
  const conditions = terms.map(
    (term) =>
      Prisma.sql`strpos(lower(translate(normalize(concat_ws(' ', "firstName", "lastName")), 'IİıÇçĞğÖöŞşÜü', 'iiiccggoossuu')), ${term}) > 0`,
  );
  if (!conditions.length) return [];
  const rows = await db.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "BusinessCustomer" WHERE "businessId"=${businessId} AND ${archived ? Prisma.sql`"archivedAt" IS NOT NULL` : Prisma.sql`"archivedAt" IS NULL`} AND ${Prisma.join(conditions, " AND ")} LIMIT 1001`;
  if (rows.length > 1000)
    throw new BadRequestException(
      "Arama çok geniş. Ad veya soyaddan daha fazla harf girin.",
    );
  return rows.map((row) => row.id);
}
