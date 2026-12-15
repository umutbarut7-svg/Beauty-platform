import type { MvpApiClient } from "./mvp-client.js";
import { resourceId } from "./finance/financial-cash.js";
import * as schedule from "./business-schedule.js";

type Api = Pick<MvpApiClient, "request">;
export const formats = {
  Hizmetler:
    "Kategori · Hizmet adı · Süre (dk) · Fiyat (TL) · Rezervasyona açık",
  Personel: "Ad · Soyad · Görünen ad · Şube adı · Rezervasyon kabulü",
  Uzmanlık: "Görünen ad · Hizmet adı",
  Vardiyalar: "Görünen ad · Gün · Başlangıç · Bitiş",
  Komisyonlar: "Görünen ad · Komisyon yüzdesi · Gerekçe",
};
export type Sheet = keyof typeof formats;
export const sheets = Object.keys(formats) as Sheet[];
export const instructions =
  "Başlıksız 1–50 satırı tablodan kopyalayın. Seçimler EVET veya HAYIR. Her uzman için haftanın tüm vardiyalarını birlikte girin (Pazartesi, 09:00, 18:00). Mevcut kayıtlar değiştirilmez. Personel eklemek hesap yetkisi vermez. Komisyon yüzdesini işaretsiz girin. İlk oran onay anından itibaren geçerlidir.";
export const key = (value: string) =>
  value.trim().normalize("NFC").replace(/ +/g, " ").toLocaleLowerCase("tr");
const dayNames = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
].map(key);
export function parse(sheet: Sheet, input: string) {
  const lines = input.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (
    !sheets.includes(sheet) ||
    lines.length > 50 ||
    !input.trim() ||
    input.length > 30000
  )
    throw new Error("Bir sayfadan 1–50 satır girin.");
  const seen = new Set<string>();
  const shifts = new Map<string, schedule.Hour[]>();
  return lines.map((line, i) => {
    const values = line.split("\t").map((v) => v.trim().normalize("NFC"));
    const [a = "", b = "", c = "", d = "", e = ""] = values;
    const fail = (reason: string): never => {
      throw new Error(i + 1 + ". satır · " + reason);
    };
    if (
      values.length !== formats[sheet].split(" · ").length ||
      values.some((v) => !v || v.length > 120 || /^[-+=@]|\p{Cc}/u.test(v))
    )
      fail("Sütunları ve boş alanları kontrol edin.");
    const identity = JSON.stringify(
      (sheet === "Hizmetler"
        ? [b]
        : sheet === "Personel"
          ? [c]
          : sheet === "Komisyonlar"
            ? [a]
            : values
      ).map(key),
    );
    if (seen.has(identity)) fail("Tekrarlanan kayıt.");
    seen.add(identity);
    if (sheet === "Personel") {
      const person = JSON.stringify([key(a), key(b)]);
      if (seen.has(person))
        fail("Aynı ad ve soyad için personel kaydını elle doğrulayın.");
      seen.add(person);
    }
    if (
      (sheet === "Hizmetler" || sheet === "Personel") &&
      !["evet", "hayır", "hayir"].includes(key(e))
    )
      fail("EVET veya HAYIR girin.");
    if (
      sheet === "Hizmetler" &&
      (!/^[1-9]\d{0,3}$/.test(c) ||
        Number(c) > 1440 ||
        !/^\d{1,10}([.,]\d{1,2})?$/.test(d))
    )
      fail("Süre 1–1440 dakika, fiyat en fazla iki ondalık hane olmalı.");
    if (sheet === "Personel" && (a.length > 80 || b.length > 80))
      fail("Ad ve soyad en fazla 80 karakter olabilir.");
    if (
      sheet === "Komisyonlar" &&
      (!/^(?:0|[1-9]\d?|100)(?:[.,]\d{1,2})?$/.test(b) ||
        Number(b.replace(",", ".")) > 100)
    )
      fail("Komisyon 0 ile 100 arasında, en fazla iki ondalık haneli olmalı.");
    if (sheet === "Vardiyalar") {
      const dayOfWeek =
        schedule.days[dayNames.indexOf(key(b))] ??
        fail("Geçerli bir gün girin.");
      const hours = shifts.get(key(a)) ?? [];
      hours.push({ dayOfWeek, startTime: c, endTime: d, isActive: true });
      try {
        schedule.validateHours(hours);
      } catch {
        fail("Çakışan veya geçersiz vardiya. Saat biçimi 09:00.");
      }
      shifts.set(key(a), hours);
    }
    return {
      a,
      b,
      c,
      d,
      enabled: key(e) === "evet",
      label: values.join(" · "),
    };
  });
}
type Preview = {
  businessId: string;
  sheet: Sheet;
  input: string;
  labels: string[];
  count: number;
  digest?: string;
  shifts?: { snapshot: schedule.Schedule; hours: schedule.Hour[] }[];
};
function endpoint(b: string) {
  if (!resourceId(b)) throw new Error("İşletme seçin.");
  return "/businesses/" + b;
}
export async function preview(
  api: Api,
  businessId: string,
  sheet: Sheet,
  input: string,
): Promise<Preview> {
  const path = endpoint(businessId);
  const rows = parse(sheet, input);
  if (sheet !== "Vardiyalar") {
    const result = await api.request<{
      businessId: string;
      digest: string;
      add: boolean[];
      problem?: string;
    }>(path + "/setup-import/preview", "POST", { sheet, input });
    if (result.businessId !== businessId) throw new Error("İşletme eşleşmedi.");
    if (result.problem) throw new Error(result.problem);
    if (
      !/^[a-f0-9]{64}$/.test(result.digest) ||
      !Array.isArray(result.add) ||
      result.add.length !== rows.length ||
      result.add.some((v) => typeof v !== "boolean")
    )
      throw new Error("Önizleme doğrulanamadı.");
    return {
      businessId,
      sheet,
      input,
      digest: result.digest,
      labels: rows.map(
        (r, i) => (result.add[i] ? "+ " : "Mevcut · ") + r.label,
      ),
      count: result.add.filter(Boolean).length,
    };
  }
  const business = await api.request<{ id: string; timezone: string }>(path);
  if (business.id !== businessId || !business.timezone)
    throw new Error("İşletme bilgileri doğrulanamadı.");
  const staff = await api.request<
    { id: string; displayName: string; isActive: boolean }[]
  >(path + "/staff");
  const shifts: NonNullable<Preview["shifts"]> = [];
  const labels: string[] = [];
  for (const person of new Set(rows.map((r) => key(r.a)))) {
    const matches = staff.filter((s) => key(s.displayName) === person);
    const m = matches[0];
    if (matches.length !== 1 || !m?.isActive)
      throw new Error(person + " · Tek bir etkin personel kaydı gerekli.");
    const snapshot = await schedule.readSchedule(
      api,
      businessId,
      m.id,
      business.timezone,
    );
    const group = rows.filter((r) => key(r.a) === person);
    const hours = group.map((r) => ({
      dayOfWeek: schedule.days[dayNames.indexOf(key(r.b))]!,
      startTime: r.c,
      endTime: r.d,
      isActive: true,
    }));
    const ids = (list: schedule.Hour[]) =>
      list
        .map((h) => [h.dayOfWeek, h.startTime, h.endTime, h.isActive].join("/"))
        .sort()
        .join("|");
    if (
      snapshot.legacyHours ||
      (snapshot.hours.length && ids(snapshot.hours) !== ids(hours))
    )
      throw new Error(
        m.displayName + " · Mevcut planı vardiya ekranından düzenleyin.",
      );
    if (!snapshot.hours.length) shifts.push({ snapshot, hours });
    labels.push(
      ...group.map(
        (r) => (snapshot.hours.length ? "Mevcut · " : "+ ") + r.label,
      ),
    );
  }
  return {
    businessId,
    sheet,
    input,
    shifts,
    labels,
    count: shifts.reduce((n, x) => n + x.hours.length, 0),
  };
}
export async function apply(api: Api, b: string, plan: Preview) {
  if (plan.businessId !== b || !plan.count)
    throw new Error("Önizlemeyi yenileyin.");
  if (plan.shifts) {
    for (const { snapshot, hours } of plan.shifts)
      await schedule.writeHours(api, b, snapshot, hours);
    return;
  }
  const r = await api.request<{
    businessId: string;
    count: number;
    digest: string;
  }>(endpoint(b) + "/setup-import/confirm", "POST", {
    sheet: plan.sheet,
    input: plan.input,
    digest: plan.digest,
  });
  if (r.businessId !== b || r.digest !== plan.digest || r.count !== plan.count)
    throw new Error("Aktarım sonucu doğrulanamadı.");
}
