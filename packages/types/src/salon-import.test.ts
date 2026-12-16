import { expect, it, vi } from "vitest";
import { apply, preview, parse } from "./salon-import.js";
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
