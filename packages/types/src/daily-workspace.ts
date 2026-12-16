import type { MvpApiClient } from "./mvp-client.js";
import { readDailyClose } from "./finance/daily-close.js";
import { object, resourceId } from "./finance/financial-cash.js";
import { agendaCounts, readAppointmentDay } from "./business-appointments.js";
import { readProducts } from "./business-inventory.js";
import { formatMinorUnits } from "./money.js";
export type WorkspaceScope = {
  id: string;
  timezone?: string;
  canManageSchedule?: boolean;
  canManageAppointments?: boolean;
  canReadFinance?: boolean;
};
const advice = new Map([
  [
    "FILL_UNUSED_CAPACITY",
    "Boş saatleri kontrol et ve uygun müşterilerle eşleştir.",
  ],
  ["REDUCE_NO_SHOWS", "Yaklaşan randevuların onaylarını gözden geçir."],
  [
    "IMPROVE_REPEAT_BOOKINGS",
    "Son ziyaretinden sonra randevu almayan müşterileri incele.",
  ],
]);
export async function readWorkspaceDay(
  api: Pick<MvpApiClient, "request">,
  b: WorkspaceScope,
  role: string,
  now = new Date(),
) {
  if (!resourceId(b.id) || !b.timezone)
    throw new Error("İşletme bilgisi eksik");
  const zone = b.timezone;
  const local = new Intl.DateTimeFormat("sv-SE", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const management =
    ["BUSINESS_OWNER", "BUSINESS_ADMIN"].includes(role) &&
    b.canManageSchedule === true;
  const path = "/businesses/" + b.id + "/intelligence/";
  const errors: string[] = [];
  async function read<T>(
    name: string,
    enabled: boolean | undefined,
    fn: () => Promise<T>,
  ) {
    if (!enabled) return;
    try {
      return await fn();
    } catch {
      errors.push(name);
      return;
    }
  }
  const [money, stock, calendar, capacity, tip] = await Promise.all([
    read("Kasa", b.canReadFinance, async () => {
      const r = await readDailyClose(api, b.id, local);
      if (r.timezone !== zone) throw new Error();
      return {
        open: r.shifts.some((s) => !s.closed),
        totals: r.totals.map((t) => ({
          breakdown: t.tenders
            .filter((x) => BigInt(x.collectedMinor) > 0n)
            .map((x) => ({
              method: x.method,
              label:
                x.method === "POS"
                  ? "POS"
                  : x.method === "CASH"
                    ? "Nakit"
                    : x.method === "BANK_TRANSFER"
                      ? "Havale"
                      : "Belirtilmemiş",
              amount: formatMinorUnits(x.collectedMinor, t.currency),
              // Quantize only the display ratio. The ledger and labels retain all minor units.
              share:
                Number(
                  (BigInt(x.collectedMinor) * 1000000n) /
                    BigInt(t.collectedMinor),
                ) / 1000000,
            })),
          gross: formatMinorUnits(t.collectedMinor, t.currency),
          refund: formatMinorUnits(t.refundedMinor, t.currency),
          net: formatMinorUnits(
            (BigInt(t.collectedMinor) - BigInt(t.refundedMinor)).toString(),
            t.currency,
          ),
        })),
      };
    }),
    read("Stok", b.canManageSchedule, async () => {
      const p = await readProducts(api, b.id, undefined, true);
      return {
        count: p.items.length + (p.nextCursor ? "+" : ""),
        names: p.items
          .slice(0, 3)
          .map((x) => x.name)
          .join(" · "),
      };
    }),
    read("Takvim", b.canManageAppointments, async () => {
      const page = await readAppointmentDay(api, b.id, local, zone);
      const visits = page.items
        .filter(
          (v) =>
            ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS"].includes(
              v.status,
            ) && Date.parse(v.endsAt) > now.getTime(),
        )
        .sort((a, c) => Date.parse(a.startsAt) - Date.parse(c.startsAt));
      return {
        more: !!page.nextCursor,
        remaining: visits.length,
        counts: agendaCounts(page.items),
        items: visits.slice(0, 3).map((v) => ({
          id: v.id,
          time: new Date(v.startsAt).toLocaleTimeString("tr-TR", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: zone,
          }),
          name: v.serviceName,
          customer: v.customerName,
          staff: v.staffName,
          appointment: v,
        })),
      };
    }),
    read("Doluluk", management, async () => {
      const x = object(await api.request(path + "daily-capacity"));
      const a = x.scheduled,
        c = x.booked;
      if (
        x.businessId !== b.id ||
        x.day !== local ||
        typeof a !== "number" ||
        typeof c !== "number" ||
        !Number.isSafeInteger(a) ||
        !Number.isSafeInteger(c) ||
        c < 0 ||
        a < c
      )
        throw new Error();
      return a ? Math.round((c / a) * 100) : null;
    }),
    read("Öneri", management, async () => {
      const items = await api.request<unknown>(path + "recommendations");
      if (!Array.isArray(items)) throw new Error();
      for (const raw of items) {
        const r = object(raw);
        if (
          r.businessId === b.id &&
          r.status === "PROPOSED" &&
          typeof r.recommendationType === "string" &&
          typeof r.observedAt === "string" &&
          Number.isFinite(Date.parse(r.observedAt)) &&
          advice.has(r.recommendationType)
        )
          return {
            text: advice.get(r.recommendationType),
            date: new Date(r.observedAt).toLocaleDateString("tr-TR", {
              timeZone: zone,
            }),
          };
      }
      return null;
    }),
  ]);
  return {
    money,
    calendar,
    capacity,
    stock,
    tip,
    errors,
    day: local,
    date: now.toLocaleDateString("tr-TR", {
      timeZone: zone,
      weekday: "long",
      day: "numeric",
      month: "long",
    }),
  };
}
export type WorkspaceDay = Awaited<ReturnType<typeof readWorkspaceDay>>;
