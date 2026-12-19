import { expect, it, vi } from "vitest";
import {
  apply,
  preview,
  parse,
  reconcile,
  prepareCustomerBatches,
  customerImportReview,
  fullSalonHeaders,
  prepareFullSalonClipboard,
  readFullSalonStatus,
} from "./salon-import.js";
import type { Hour, Schedule } from "./business-schedule.js";
const team = "Test\tKişi\tİsim\tMerkez\tEVET";
it("rejects ambiguous personnel and invalid or duplicate service rows before a request", () => {
  expect(parse("Personel", team)[0]?.enabled).toBe(true);
  expect(() =>
    parse("Personel", team + "\n" + team.replace("İsim", "Başka")),
  ).toThrow();
  expect(() => parse("Hizmetler", "Saç\tKesim\t45\t1.200,95\tEVET")).toThrow();
  expect(() => parse("Uzmanlık", "İsim\tKesim\nisim\tKESİM")).toThrow();
  expect(() =>
    parse("Vardiyalar", "İsim\tPazar\t09:00\t11:00\nİsim\tPazar\t10:59\t12:00"),
  ).toThrow();
});
it("accepts exact minute Excel time cells without truncating non-zero seconds", () => {
  const row = "Test\tPazartesi\t09:00:00\t20:00:00";
  expect(parse("Vardiyalar", row)[0]).toMatchObject({ c: "09:00", d: "20:00" });
  expect(() =>
    parse("Vardiyalar", row.replace("09:00:00", "09:00:01")),
  ).toThrow();
  expect(() =>
    parse("Vardiyalar", row.replace("20:00:00", "24:00:00")),
  ).toThrow();
  expect(() =>
    parse("Vardiyalar", row + "\n" + "Test\tPazartesi\t09:00\t20:00"),
  ).toThrow();
});
it("confirms exactly the previewed tenant and skips existing rows", async () => {
  const digest = "a".repeat(64);
  const request = vi
    .fn()
    .mockResolvedValueOnce({ businessId: "b", digest, add: [true, false] })
    .mockResolvedValueOnce({ businessId: "b", digest, count: 1 });
  const input = "Saç\tKesim\t45\t1200,95\tEVET\nSaç\tBakım\t30\t700\tHAYIR";
  const plan = await preview({ request }, "b", "Hizmetler", input);
  expect(plan.count).toBe(1);
  await expect(apply({ request }, "other", plan)).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(1);
  await apply({ request }, "b", plan);
  expect(request).toHaveBeenLastCalledWith(
    "/businesses/b/setup-import/confirm",
    "POST",
    { sheet: "Hizmetler", input, digest },
  );
});
it("previews all shifts, protects existing hours and confirms a new weekly plan once", async () => {
  const zone = "Europe/Istanbul";
  const revision = "c".repeat(64);
  const hour = {
    id: "h",
    dayOfWeek: "MONDAY",
    startTime: "09:00",
    endTime: "18:00",
    isActive: true,
    legacy: false,
  };
  const snapshot = {
    businessId: "b",
    staffId: "staff",
    timezone: zone,
    revision,
    hours: [],
    legacyHours: false,
    timeOff: [],
  };
  const request = vi.fn();
  const prepare = (hours: (typeof hour)[]) =>
    request
      .mockResolvedValueOnce({ id: "b", timezone: zone })
      .mockResolvedValueOnce([
        { id: "staff", displayName: "Test", isActive: true },
      ])
      .mockResolvedValueOnce({ ...snapshot, hours });
  const input = "Test\tPazartesi\t09:00\t18:00";
  prepare([]);
  const plan = await preview({ request }, "b", "Vardiyalar", input);
  request.mockResolvedValueOnce({ ...snapshot, hours: [hour] });
  await apply({ request }, "b", plan);
  expect(request).toHaveBeenLastCalledWith(
    "/businesses/b/staff/staff/schedule/confirmed/hours",
    "PUT",
    expect.objectContaining({ expectedRevision: revision }),
  );
  prepare([hour]);
  expect((await preview({ request }, "b", "Vardiyalar", input)).count).toBe(0);
  prepare([hour]);
  await expect(
    preview({ request }, "b", "Vardiyalar", input.replace("18:00", "19:00")),
  ).rejects.toThrow();
});

it("previews precise model names, separate unit pricing and legacy rows together", () => {
  const base = "Saç\tKaynak\t45\t2,50\tEVET";
  const model = base + "\tMikro\tA\tDoğal\t50 cm\tEVET";
  const fixed = base + "\t\t\tKısa\t\tHAYIR";
  const legacy = base.replace("Kaynak", "Kesim");
  const rows = parse(
    "Hizmetler",
    [model, fixed, legacy + "\t\t\t\t\t"].join("\n"),
  );
  expect(rows[0]?.serviceName).toBe(
    "Kaynak · Mikro · A · Doğal · adet · 50 cm",
  );
  expect(rows[0]?.label).toContain("2,50 TL/adet");
  expect(rows[1]?.option.measure).toBeNull();
  expect(rows[2]).toEqual(parse("Hizmetler", legacy)[0]);
  for (const bad of [
    model + "\n" + base,
    base + "\n" + model,
    model + "\n" + model.replace("Doğal", "DOĞAL"),
    model.replace("Doğal", ""),
    model.replace("50 cm", "adet"),
    model.replace("50 cm", "x".repeat(55)),
    model + "\n" + model.slice(0, -4) + "HAYIR",
    model.slice(0, -4),
    model.replace("Doğal", "=A1"),
  ]) {
    expect(() => parse("Hizmetler", bad)).toThrow();
  }
});
it("groups expert links without hiding existing rows or relaxing unrelated limits", async () => {
  const rows = Array.from({ length: 100 }, (_, i) => "Test\tCare " + i);
  expect(parse("Uzmanlık", rows.join("\n"))).toHaveLength(100);
  expect(() => parse("Uzmanlık", [...rows, "Other\tCut"].join("\n"))).toThrow();
  expect(() =>
    parse("Uzmanlık", [...rows.slice(0, 62), rows[0]].join("\n")),
  ).toThrow(/Tekrarlanan/);
  expect(() =>
    parse(
      "Hizmetler",
      rows
        .slice(0, 51)
        .map((x) => x + "\t30\t100\tEVET")
        .join("\n"),
    ),
  ).toThrow(/50/);
  const request = vi.fn().mockResolvedValue({
    businessId: "b",
    digest: "a".repeat(64),
    add: [true, false, false],
  });
  const plan = await preview(
    { request },
    "b",
    "Uzmanlık",
    "Test\tCut\nOther\tCut\ntest\tCare",
  );
  expect(plan.groups).toEqual([
    { title: "Test · 1 yeni · 1 mevcut", items: ["+ Cut", "Mevcut · Care"] },
    { title: "Other · 0 yeni · 1 mevcut", items: ["Mevcut · Cut"] },
  ]);
});
it("normalizes Turkish phone variants and rejects repeated contact details", () => {
  const rows = parse(
    "Müşteriler",
    "Ad\tSoyad\t0555 000 00 01\t\nBaşka\tKişi\t\tExample@EXAMPLE.TEST",
  );
  expect(rows.map((r) => [r.c, r.d])).toEqual([
    ["+905550000001", ""],
    ["", "example@example.test"],
  ]);
  expect(() =>
    parse(
      "Müşteriler",
      "Ad\tSoyad\t05550000001\t\nBaşka\tKişi\t+905550000001\t",
    ),
  ).toThrow(/tekrarlanıyor/);
  expect(() => parse("Müşteriler", "Ad\tSoyad\t\t")).toThrow();
});

it("accepts contactless CRM only with explicit consent to that import mode, never with a contact", () => {
  const input = "Synthetic\tCustomer\t\t\tSADECE_CRM";
  expect(parse("Müşteriler", input)[0]).toMatchObject({
    a: "Synthetic",
    b: "Customer",
    c: "",
    d: "",
    label: "Synthetic Customer · Yalnız işletme CRM",
  });
  for (const invalid of [
    "Synthetic\tCustomer\t\t\tYES",
    "Synthetic\tCustomer\t05550000001\t\tSADECE_CRM",
    input + "\nSYNTHETIC\tCustomer\t\t\tSADECE_CRM",
    input + "\nSynthetic\tCUSTOMER\t\tx@example.test",
    "Synthetic\tCustomer\t\tx@example.test\n" + input,
  ])
    expect(() => parse("Müşteriler", invalid)).toThrow();
});

it("preflights all three pilot experts before any assignment and refreshes partial setup without duplicate writes", async () => {
  const businessId = "b";
  const timezone = "Europe/Istanbul";
  const staff = ["s1", "s2", "s3"].map((id, i) => ({
    id,
    displayName: "Test " + (i + 1),
    isActive: true,
  }));
  const weekdays = [
    ["Pazartesi", "MONDAY"],
    ["Çarşamba", "WEDNESDAY"],
    ["Perşembe", "THURSDAY"],
    ["Cuma", "FRIDAY"],
    ["Cumartesi", "SATURDAY"],
    ["Pazar", "SUNDAY"],
  ] as const;
  const input = staff
    .flatMap((person) =>
      weekdays.map(
        ([day]) => person.displayName + "\t" + day + "\t09:00:00\t20:00:00",
      ),
    )
    .join("\n");
  const records = new Map<string, Schedule>(
    staff.map(({ id }) => [
      id,
      {
        businessId,
        staffId: id,
        timezone,
        revision: "a".repeat(64),
        hours: [],
        legacyHours: false,
        timeOff: [],
      },
    ]),
  );
  const hours: Hour[] = weekdays.map(([, dayOfWeek]) => ({
    dayOfWeek,
    startTime: "09:00",
    endTime: "20:00",
    isActive: true,
  }));
  const saved = (snapshot: Schedule, next: Hour[]): Schedule => ({
    ...snapshot,
    revision: "b".repeat(64),
    hours: next.map((h, i) => ({
      ...h,
      id: snapshot.staffId + "-" + i,
      legacy: false,
    })),
  });
  const writes: string[] = [];
  const request = vi.fn().mockImplementation(
    async (
      url: string,
      method?: string,
      body?: {
        expectedCount: number;
        entries: {
          staffId: string;
          hours: Hour[];
          expectedRevision: string;
        }[];
      },
    ) => {
      if (url === "/businesses/b") return { id: businessId, timezone };
      if (url === "/businesses/b/staff") return staff;
      if (
        url === "/businesses/b/staff-schedule/import/confirm" &&
        method === "POST"
      ) {
        const entries = body!.entries;
        // Simulate the new atomic server contract: no changes on any stale row.
        if (
          entries.some(
            (e) => records.get(e.staffId)?.revision !== e.expectedRevision,
          )
        )
          throw new Error("yeniden önizleyin");
        const pending = entries.filter(
          (e) => !records.get(e.staffId)!.hours.length,
        );
        expect(pending.reduce((sum, e) => sum + e.hours.length, 0)).toBe(
          body!.expectedCount,
        );
        for (const e of pending) {
          writes.push(e.staffId);
          records.set(e.staffId, saved(records.get(e.staffId)!, e.hours));
        }
        return {
          businessId,
          count: body!.expectedCount,
          schedules: entries.map((e) => records.get(e.staffId)!),
        };
      }
      if (method && method !== "GET")
        throw new Error("Sequential write disallowed");
      return records.get(url.split("/")[4]!);
    },
  );
  const plan = await preview({ request }, businessId, "Vardiyalar", input);
  expect(plan.count).toBe(18);
  // The last expert was configured independently after the preview.
  records.set("s3", saved(records.get("s3")!, hours));
  await expect(apply({ request }, businessId, plan)).rejects.toThrow(
    /yeniden önizleyin/,
  );
  expect(writes).toEqual([]);
  const refreshed = await preview({ request }, businessId, "Vardiyalar", input);
  expect(refreshed.count).toBe(12);
  // Even an already-matching expert, whom the import would otherwise skip,
  // remains part of the reviewed pilot schedule. A later change must stop
  // new writes rather than silently finish with unexpected existing hours.
  records.set("s3", {
    ...saved(
      records.get("s3")!,
      hours.map((h) => ({ ...h, endTime: "19:00" })),
    ),
    revision: "c".repeat(64),
  });
  await expect(apply({ request }, businessId, refreshed)).rejects.toThrow(
    /yeniden önizleyin/,
  );
  expect(writes).toEqual([]);
  records.set("s3", {
    ...saved(records.get("s3")!, hours),
    revision: "d".repeat(64),
  });
  const reviewed = await preview({ request }, businessId, "Vardiyalar", input);
  expect(reviewed.count).toBe(12);
  await apply({ request }, businessId, reviewed);
  expect(request).toHaveBeenLastCalledWith(
    "/businesses/b/staff-schedule/import/confirm",
    "POST",
    expect.objectContaining({
      expectedCount: 12,
      entries: expect.arrayContaining([
        expect.objectContaining({
          staffId: "s3",
          expectedRevision: "d".repeat(64),
        }),
      ]),
    }),
  );
  expect(writes).toEqual(["s1", "s2"]);
  expect([...records.values()].map((row) => row.hours.length)).toEqual([
    6, 6, 6,
  ]);
  expect(
    (await preview({ request }, businessId, "Vardiyalar", input)).count,
  ).toBe(0);
});

it("reconciles only through the receipt endpoint and never resends raw import rows", async () => {
  const digest = "a".repeat(64);
  const plan = {
    businessId: "b",
    sheet: "Müşteriler",
    digest,
    count: 2,
    input: "private rows",
  } as const;
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      businessId: "b",
      sheet: plan.sheet,
      digest,
      state: "CONFIRMED",
      count: 2,
    })
    .mockResolvedValueOnce({
      businessId: "b",
      sheet: plan.sheet,
      digest,
      state: "UNVERIFIED",
    });
  await expect(reconcile({ request }, "b", plan)).resolves.toBe(true);
  await expect(reconcile({ request }, "b", plan)).resolves.toBe(false);
  expect(request.mock.calls).toEqual(
    Array(2).fill([
      "/businesses/b/setup-import/receipt",
      "POST",
      { sheet: plan.sheet, digest },
    ]),
  );
  await expect(reconcile({ request }, "other", plan)).rejects.toThrow();
  await expect(
    reconcile({ request }, "b", { ...plan, sheet: "Vardiyalar" }),
  ).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});
it("rejects a receipt with a mismatched tenant, sheet, digest or committed count", async () => {
  const digest = "a".repeat(64);
  const plan = {
    businessId: "b",
    sheet: "Personel",
    digest,
    count: 1,
  } as const;
  const result = { ...plan, state: "CONFIRMED" };
  for (const mismatch of [
    { businessId: "other" },
    { sheet: "Hizmetler" },
    { digest: "b".repeat(64) },
    { count: 2 },
    { state: "UNKNOWN" },
  ]) {
    const request = vi.fn().mockResolvedValue({ ...result, ...mismatch });
    await expect(reconcile({ request }, "b", plan)).rejects.toThrow(
      "Aktarım doğrulaması eşleşmedi.",
    );
  }
});

it("validates a complete 646-row synthetic customer sheet locally, preserving every bounded server batch", () => {
  const rows = Array.from({ length: 646 }, (_, i) =>
    i % 3 === 0
      ? ["Synthetic", "Customer" + i, "", "", "SADECE_CRM"].join("\t")
      : ["Synthetic", "Customer" + i, "", "fixture" + i + "@example.test"].join(
          "\t",
        ),
  );
  const sheet = rows.join("\r\n");
  const prepared = prepareCustomerBatches(sheet);
  expect(prepared.total).toBe(646);
  expect(prepared.batches).toHaveLength(13);
  expect(prepared.batches[0]).toMatchObject({ from: 1, to: 50 });
  expect(prepared.batches[12]).toMatchObject({ from: 601, to: 646 });
  expect(prepared.batches.flatMap((batch) => batch.input.split("\n"))).toEqual(
    rows,
  );
  for (const batch of prepared.batches)
    expect(parse("Müşteriler", batch.input)).toHaveLength(
      batch.to - batch.from + 1,
    );
  expect(() => parse("Müşteriler", sheet)).toThrow();
  const last = prepared.batches[12]!;
  const labels = parse("Müşteriler", last.input).map((r) => "+ " + r.label);
  const masked = customerImportReview(last.input, labels, last.from);
  expect(masked[0]).toContain("601. satır");
  expect(masked.join(" ")).not.toContain("Synthetic");
  expect(masked.join(" ")).not.toContain("@example.test");
});

it("refuses cross-batch duplicate contacts or ambiguous contactless identities before any import", () => {
  const rows = Array.from({ length: 51 }, (_, i) =>
    ["Synthetic", "Customer" + i, "", "fixture" + i + "@example.test"].join(
      "\t",
    ),
  );
  rows[50] = "Another\tCustomer\t\tFIXTURE0@example.test";
  expect(() => prepareCustomerBatches(rows.join("\n"))).toThrow(
    /51. satır.*tekrarlanıyor/,
  );
  rows[0] = "Synthetic\tContactless\t\t\tSADECE_CRM";
  rows[50] = "synthetic\tCONTACTLESS\t\tother@example.test";
  expect(() => prepareCustomerBatches(rows.join("\n"))).toThrow(
    /51. satır.*elle doğrulayın/,
  );
});

function legacyLine(name: string, phone = "-", fileNo = "-") {
  const cells = Array<string>(19).fill("-");
  cells[0] = name;
  cells[3] = fileNo;
  cells[5] = phone;
  cells[7] = "EVET";
  cells[17] = "123.45";
  return cells.join("\t");
}
it("preserves a Full Salon opening as distinct source rows across batches without financial or consent imports", () => {
  const header = fullSalonHeaders.join("\t");
  const lines = [
    legacyLine("Synthetic", "05550000001", "001"),
    ...Array.from({ length: 49 }, () => legacyLine("Synthetic")),
    legacyLine("Synthetic Other", "+905550000001"),
    legacyLine("Another Synthetic", "05550000002"),
  ];
  const prepared = prepareFullSalonClipboard(
    [header, ...lines].join("\n"),
    "a".repeat(64),
  );
  expect(prepared.total).toBe(52);
  expect(prepared.batches.map((b) => [b.from, b.to])).toEqual([
    [1, 50],
    [51, 52],
  ]);
  const rows = prepared.batches.flatMap((b) => parse("Müşteriler", b.input));
  expect(rows[0]).toMatchObject({
    a: "Synthetic",
    b: "",
    c: "",
    fullSalon: {
      rowNumber: 1,
      originalPhone: "05550000001",
      fileNo: "001",
      contactReview: true,
    },
  });
  expect(rows[50]).toMatchObject({
    c: "",
    fullSalon: { rowNumber: 51, contactReview: true },
  });
  expect(rows[51]).toMatchObject({
    c: "+905550000002",
    fullSalon: { rowNumber: 52, contactReview: false },
  });
  expect(prepared.batches.map((b) => b.input).join("\n")).not.toContain(
    "123.45",
  );
  expect(prepared.batches.map((b) => b.input).join("\n")).not.toContain("EVET");
  expect(
    customerImportReview(
      prepared.batches[1]!.input,
      rows.slice(50).map((r) => "+ " + r.label),
    ),
  ).toEqual([
    "51. kaynak satırı · Yeni · İletişim incelemesi",
    "52. kaynak satırı · Yeni · İletişim var",
  ]);
  expect(() =>
    parse(
      "Müşteriler",
      prepared.batches[1]!.input + "\n" + prepared.batches[1]!.input,
    ),
  ).toThrow(/Tekrarlanan/);
  expect(() =>
    prepareFullSalonClipboard(header + "\nSynthetic", "a".repeat(64)),
  ).toThrow(/sütunları/);
});
it("validates non-content Full Salon reconciliation without accepting missing or foreign rows", async () => {
  const response = {
    businessId: "b",
    total: 3,
    imported: 2,
    active: 2,
    contactReview: 1,
    missingRows: [2],
  };
  const api = { request: vi.fn().mockResolvedValue(response) };
  await expect(readFullSalonStatus(api as never, "b")).resolves.toEqual(
    response,
  );
  api.request.mockResolvedValueOnce({ ...response, missingRows: [4] });
  await expect(readFullSalonStatus(api as never, "b")).rejects.toThrow(
    /doğrulanamadı/,
  );
});
