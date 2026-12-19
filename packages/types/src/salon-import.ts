import type { MvpApiClient } from "./mvp-client.js";
import { resourceId } from "./finance/financial-cash.js";
import * as schedule from "./business-schedule.js";

import { perUnit } from "./booking-basket.js";
import { serviceOption } from "./business-management.js";

export const modelHint =
  "Model için sona beş sütun ekleyin. Alt grup · Seri · Model · Ölçü · Adet başına (EVET/HAYIR). Alt grup, seri ve ölçü boş kalabilir. EVET ise fiyat tek adet, süre tüm randevu içindir. Uzmanlıkta önizlemedeki tam hizmet adını kullanın.";

type Api = Pick<MvpApiClient, "request">;
export const formats = {
  Hizmetler:
    "Kategori · Hizmet adı · Süre (dk) · Fiyat (TL) · Rezervasyona açık",
  Personel: "Ad · Soyad · Görünen ad · Şube adı · Rezervasyon kabulü",
  Uzmanlık: "Görünen ad · Hizmet adı",
  Vardiyalar: "Görünen ad · Gün · Başlangıç · Bitiş",
  Müşteriler: "Ad · Soyad · Telefon · E-posta (· SADECE_CRM)",
  Komisyonlar: "Görünen ad · Komisyon yüzdesi · Gerekçe",
};
export type Sheet = keyof typeof formats;
export const sheets = Object.keys(formats) as Sheet[];
export const instructions =
  "Başlıksız, uzmanlık için en çok 100, diğer sayfalar için 50 satır girin. Mevcut kayıtlar değiştirilmez.";
const limit = (sheet: Sheet) => (sheet === "Uzmanlık" ? 100 : 50);
export function guidance(sheet: Sheet) {
  const hint = {
    Hizmetler:
      "Eksik kategoriler eklenir. Rezervasyon için EVET veya HAYIR yazın.",
    Uzmanlık:
      "Her satıra bir uzman ve bir hizmet yazın. Modelli hizmetlerde önizlemedeki tam adı kullanın.",
    Personel:
      "Rezervasyon kabulü için EVET veya HAYIR yazın. Personel eklemek hesap yetkisi vermez.",
    Vardiyalar:
      "Her uzman için haftanın tüm vardiyalarını birlikte girin (Pazartesi, 09:00, 18:00). Birden fazla uzmanın vardiyaları tek işlemde kaydedilir.",
    Müşteriler:
      "Telefon veya e-posta boşsa sütununu koruyun. İkisi de yoksa beşinci sütuna SADECE_CRM yazın. Aynı adlı kayıtları elle kontrol edin. Türkiye numaraları +90 biçimine çevrilir. Aktarım hesap veya pazarlama izni oluşturmaz.",
    Komisyonlar:
      "Komisyon yüzdesini işaretsiz girin. İlk oran onay anından itibaren geçerlidir.",
  };
  return (
    "Başlık olmadan en fazla " +
    limit(sheet) +
    " satır yapıştırın. " +
    hint[sheet] +
    " Mevcut kayıtlar değiştirilmez."
  );
}
export const key = (value: string) =>
  value.trim().normalize("NFC").replace(/ +/g, " ").toLocaleLowerCase("tr");
// A name is not an identity. Fold Turkish dotted/dotless I together only
// for conservative manual-review hints, including foreign names.
export const customerNameReviewKey = (value: string) =>
  key(value.normalize("NFC").replace(/[Iİıi]/g, "i"));
const dayNames = [
  "Pazartesi",
  "Salı",
  "Çarşamba",
  "Perşembe",
  "Cuma",
  "Cumartesi",
  "Pazar",
].map(key);
// Pricing changes must not create a second copy of the same physical option.
export function modelKey(option: {
  serviceGroup: string | null;
  subgroup: string | null;
  series: string | null;
  modelName: string | null;
  measure: string | null;
}) {
  const size = perUnit(option.measure)
    ? option.measure?.trim().replace(/^adet(?:$|\s*·\s*)/i, "")
    : option.measure;
  return JSON.stringify(
    [
      option.serviceGroup,
      option.subgroup,
      option.series,
      option.modelName,
      size,
    ].map((v) => key(v ?? "")),
  );
}
export function customerPhone(value: string) {
  if (!/^\+?[0-9][0-9 ()-]{5,24}$/.test(value))
    throw new Error("Telefon biçimini kontrol edin.");
  const digits = value.replace(/\D/g, "");
  const tr = digits.match(/^(?:(?:00)?90|0)?([2-5]\d{9})$/);
  if (tr && (!value.startsWith("+") || digits.startsWith("90")))
    return "+90" + tr[1];
  if (value.startsWith("+") && /^[1-9]\d{7,14}$/.test(digits))
    return "+" + digits;
  throw new Error("Telefonu Türkiye numarası veya +ülke kodu ile girin.");
}
export function customerPhoneAliases(phone: string) {
  if (!/^\+90[2-5]\d{9}$/.test(phone)) return [phone, phone.slice(1)];
  const local = phone.slice(3);
  return [phone, "90" + local, "0090" + local, "0" + local, local];
}
// Full Salon opening is a distinct, immutable source-row import. Contacts
// are never identity keys on this path: repeated/invalid contacts remain
// source evidence, not an account binding or a communication permission.
export const fullSalonHeaders = [
  "Müşteri Adı",
  "TC No",
  "Kayıt Tarihi",
  "Dosya No",
  "Doğum Tarihi",
  "Cep Telefonu",
  "Eposta",
  "SMS Durumu",
  "Açıklama",
  "Grubu",
  "Kaynağı",
  "Temsilci",
  "Cinsiyet",
  "İskonto Oranı",
  "Satış Sayısı",
  "Toplam Satış",
  "Randevu Sayısı",
  "Açık Bakiye",
  "Puan",
] as const;
const fullSalonMarker = "FULL_SALON_OPENING";
const sourceValue = (value: string) => {
  const clean = value.trim().normalize("NFC");
  return ["", "-", "--"].includes(clean) ? "" : clean;
};
export function isFullSalonClipboard(input: string) {
  return (
    input.split(/\r?\n/, 1)[0]?.split("\t").map(key).join("\t") ===
    fullSalonHeaders.map(key).join("\t")
  );
}
export type FullSalonRow = {
  rowNumber: number;
  total: number;
  digest: string;
  fullName: string;
  originalPhone: string;
  originalEmail: string;
  fileNo: string;
  contactReview: boolean;
};
function fullSalonContact(phone: string, email: string) {
  let canonicalPhone = "";
  try {
    canonicalPhone = phone ? customerPhone(phone) : "";
  } catch {
    /* source only */
  }
  const canonicalEmail = email.toLowerCase();
  return {
    phone: canonicalPhone,
    email:
      canonicalEmail &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(canonicalEmail) &&
      !/^[-+=@]|\p{Cc}/u.test(canonicalEmail)
        ? canonicalEmail
        : "",
  };
}
export function prepareFullSalonClipboard(input: string, digest: string) {
  if (
    input.length > 600_000 ||
    !isFullSalonClipboard(input) ||
    !/^[a-f0-9]{64}$/.test(digest)
  )
    throw new Error("Full Salon başlıklarını ve dosyayı kontrol edin.");
  const lines = input
    .replace(/\r\n?/g, "\n")
    .replace(/\n+$/, "")
    .split("\n")
    .slice(1);
  if (!lines.length || lines.length > 1000)
    throw new Error("Full Salon listesi 1–1000 satır olmalı.");
  const rows = lines.map((line, index) => {
    const cells = line.split("\t");
    if (cells.length !== fullSalonHeaders.length)
      throw new Error(`${index + 1}. satır · Full Salon sütunları eksik.`);
    const fullName = cells[0]!.trim().normalize("NFC");
    const originalPhone = sourceValue(cells[5]!);
    const originalEmail = sourceValue(cells[6]!);
    const fileNo = sourceValue(cells[3]!);
    return {
      fullName,
      originalPhone,
      originalEmail,
      fileNo,
      ...fullSalonContact(originalPhone, originalEmail),
    };
  });
  const contacts = new Map<string, number>();
  for (const row of rows)
    for (const contact of [row.phone, row.email].filter(Boolean))
      contacts.set(contact, (contacts.get(contact) ?? 0) + 1);
  const prepared = rows
    .map((row, index) =>
      [
        fullSalonMarker,
        index + 1,
        rows.length,
        digest,
        row.fullName,
        row.originalPhone,
        row.originalEmail,
        row.fileNo,
        (row.originalPhone && !row.phone) ||
        (row.originalEmail && !row.email) ||
        [row.phone, row.email].some((c) => (contacts.get(c) ?? 0) > 1)
          ? "REVIEW"
          : "CLEAR",
      ].join("\t"),
    )
    .join("\n");
  return prepareCustomerBatches(prepared);
}
function parseFullSalonRow(values: string[], fail: (reason: string) => never) {
  const [
    ,
    num = "",
    totalText = "",
    digest = "",
    fullName = "",
    originalPhone = "",
    originalEmail = "",
    fileNo = "",
    review = "",
  ] = values;
  const rowNumber = Number(num),
    total = Number(totalText);
  if (
    values.length !== 9 ||
    !/^[1-9]\d{0,3}$/.test(num) ||
    !/^[1-9]\d{0,3}$/.test(totalText) ||
    rowNumber > total ||
    total > 1000 ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    !fullName ||
    fullName.length > 200 ||
    originalPhone.length > 80 ||
    originalEmail.length > 254 ||
    fileNo.length > 80 ||
    [fullName, originalPhone, originalEmail, fileNo].some((v) =>
      /\p{Cc}/u.test(v),
    ) ||
    !["REVIEW", "CLEAR"].includes(review)
  )
    fail("Full Salon kaynak satırı geçersiz.");
  const words = fullName.split(/\s+/),
    lastName = words.length > 1 ? words.pop()! : "",
    firstName = words.join(" ");
  if (firstName.length > 100 || lastName.length > 100)
    fail("Müşteri adı alan sınırını aşıyor.");
  const { phone, email } = fullSalonContact(originalPhone, originalEmail);
  const contactReview =
    review === "REVIEW" ||
    (!!originalPhone && !phone) ||
    (!!originalEmail && !email);
  const fullSalon: FullSalonRow = {
    rowNumber,
    total,
    digest,
    fullName,
    originalPhone,
    originalEmail,
    fileNo,
    contactReview,
  };
  return {
    a: firstName,
    b: lastName,
    c: contactReview ? "" : phone,
    d: contactReview ? "" : email,
    enabled: false,
    option: serviceOption(lastName, null),
    serviceName: lastName,
    label:
      "Full Salon " +
      rowNumber +
      " · " +
      (contactReview ? "İletişim incelemesi" : "Kaynak kaydı"),
    fullSalon,
  };
}
export function parse(sheet: Sheet, input: string) {
  return parseRows(sheet, input, limit(sheet), 30_000);
}
function parseRows(
  sheet: Sheet,
  input: string,
  maxRows: number,
  maxChars: number,
) {
  const lines = input.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  if (
    !sheets.includes(sheet) ||
    lines.length > maxRows ||
    !input.trim() ||
    input.length > maxChars
  )
    throw new Error(
      "Bir sayfadan 1–" +
        maxRows +
        " satır girin (en fazla " +
        maxChars.toLocaleString("tr-TR") +
        " karakter).",
    );
  const seen = new Set<string>();
  const customerNames = new Set<string>();
  const crmOnlyNames = new Set<string>();
  const shifts = new Map<string, schedule.Hour[]>();
  const flat = new Set<string>();
  const groups = new Set<string>();
  const sourceRows = new Set<number>();
  let sourceIdentity: string | undefined;
  const sourceMode =
    sheet === "Müşteriler" && lines[0]?.startsWith(fullSalonMarker + "\t");
  return lines.map((line, i) => {
    const values = line.split("\t").map((v) => v.trim().normalize("NFC"));
    // Excel time cells can be copied/exported with a seconds component.
    // Normalize only exact minute values; never truncate non-zero seconds.
    if (sheet === "Vardiyalar") {
      for (const column of [2, 3]) {
        if (values[column] !== undefined)
          values[column] = values[column].replace(/^(\d{2}:\d{2}):00$/, "$1");
      }
    }
    const [a = "", b = "", c = "", d = "", e = ""] = values;
    const fail = (reason: string): never => {
      throw new Error(i + 1 + ". satır · " + reason);
    };
    if (sheet === "Müşteriler") {
      if (sourceMode) {
        if (a !== fullSalonMarker)
          fail("Kaynak türleri aynı grupta karıştırılamaz.");
        const row = parseFullSalonRow(values, fail);
        const identity = row.fullSalon.digest + ":" + row.fullSalon.total;
        if (
          sourceRows.has(row.fullSalon.rowNumber) ||
          (sourceIdentity && identity !== sourceIdentity)
        )
          fail("Tekrarlanan veya farklı Full Salon kaynak satırı.");
        sourceRows.add(row.fullSalon.rowNumber);
        sourceIdentity = identity;
        return row;
      }
      if (a === fullSalonMarker)
        fail("Kaynak türleri aynı grupta karıştırılamaz.");
      const crmOnly = values.length === 5 && e === "SADECE_CRM" && !c && !d;
      if (
        (!crmOnly && values.length !== 4) ||
        !a ||
        !b ||
        a.length > 100 ||
        b.length > 100 ||
        [a, b].some((v) => /^[-+=@]|\p{Cc}/u.test(v)) ||
        (!c && !d && !crmOnly)
      )
        fail("Ad, soyad ve iletişim bilgisi veya SADECE_CRM gerekli.");
      const name = JSON.stringify([
        customerNameReviewKey(a),
        customerNameReviewKey(b),
      ]);
      if (crmOnlyNames.has(name) || (crmOnly && customerNames.has(name)))
        fail("İletişimsiz aynı adlı müşterileri elle doğrulayın.");
      customerNames.add(name);
      if (crmOnly) crmOnlyNames.add(name);
      let phone = "";
      try {
        phone = c ? customerPhone(c) : "";
      } catch {
        fail("Telefonu Türkiye numarası veya +ülke kodu ile girin.");
      }
      const email = d.toLowerCase();
      if (
        email &&
        (email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          /^[-+=@]|\p{Cc}/u.test(email))
      )
        fail("E-posta biçimini kontrol edin.");
      for (const contact of [phone, email].filter(Boolean)) {
        if (seen.has(contact))
          fail("Telefon veya e-posta tabloda tekrarlanıyor.");
        seen.add(contact);
      }
      return {
        a,
        b,
        c: phone,
        d: email,
        enabled: false,
        option: serviceOption(b, null),
        serviceName: b,
        label: [a + " " + b, phone, email, crmOnly ? "Yalnız işletme CRM" : ""]
          .filter(Boolean)
          .join(" · "),
      };
    }
    const width = formats[sheet].split(" · ").length;
    const extended = sheet === "Hizmetler" && values.length === width + 5;
    if (
      (!extended && values.length !== width) ||
      values.slice(0, width).some((v) => !v) ||
      values.some((v) => v.length > 120 || /^[-+=@]|\p{Cc}/u.test(v))
    )
      fail("Sütunları ve boş alanları kontrol edin.");
    let option = serviceOption(b, null);
    if (extended && values.slice(width).some(Boolean)) {
      const [subgroup = "", series = "", modelName = "", size = "", unit = ""] =
        values.slice(width);
      if (!["evet", "hayır", "hayir"].includes(key(unit)))
        fail("Adet başına fiyat için EVET veya HAYIR girin.");
      if (/^adet(?:$|\s*·)/i.test(size))
        fail("Adet seçimini son sütunda belirtin.");
      if ([b, subgroup, series, modelName, size].some((v) => v.includes("·")))
        fail("Model alanlarında · ayırıcı olarak kullanılır.");
      const measure =
        key(unit) === "evet" ? (size ? "adet · " + size : "adet") : size;
      try {
        option = serviceOption(b, { subgroup, series, modelName, measure });
      } catch (error) {
        fail(error instanceof Error ? error.message : "Geçersiz model.");
      }
    }
    const serviceName = option.serviceGroup
      ? Object.values(option).filter(Boolean).join(" · ")
      : b;
    if (sheet === "Hizmetler") {
      if (option.serviceGroup) {
        const id = modelKey(option);
        if (seen.has(id)) fail("Tekrarlanan model. Fiyat tipini kontrol edin.");
        seen.add(id);
      }
      (option.serviceGroup ? groups : flat).add(key(b));
      if (flat.has(key(b)) && groups.has(key(b)))
        fail("Aynı hizmeti hem düz hem modelli aktarmayın.");
    }
    const identity = JSON.stringify(
      (sheet === "Hizmetler"
        ? [serviceName]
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
      option,
      serviceName,
      label: option.serviceGroup
        ? serviceName +
          " — " +
          d +
          (perUnit(option.measure) ? " TL/adet" : " TL") +
          " · " +
          c +
          " dk · " +
          a +
          " · Rezervasyon " +
          e
        : values.slice(0, width).join(" · "),
    };
  });
}
export type CustomerBatch = { input: string; from: number; to: number };
// Local-only full sheet validation. Server transaction and payload limits
// remain unchanged. No batch is sent until the owner previews it individually.
export function prepareCustomerBatches(input: string) {
  const rows = parseRows("Müşteriler", input, 1000, 600_000);
  const lines = input.replace(/\r\n?/g, "\n").replace(/\n+$/, "").split("\n");
  const batches: CustomerBatch[] = [];
  let from = 0;
  for (let i = 0; i < lines.length;) {
    let count = 0,
      size = 0;
    while (i + count < lines.length && count < limit("Müşteriler")) {
      const next = lines[i + count]!.length + (count ? 1 : 0);
      if (size + next > 30_000) break;
      size += next;
      count++;
    }
    if (!count) throw new Error(i + 1 + ". satır · Aktarım sınırını aşıyor.");
    const batchInput = lines.slice(i, i + count).join("\n");
    parse("Müşteriler", batchInput);
    batches.push({ input: batchInput, from: from + 1, to: from + count });
    from += count;
    i += count;
  }
  if (from !== rows.length) throw new Error("Aktarım satırları doğrulanamadı.");
  return { total: rows.length, batches };
}

// No raw customer names or contact addresses enter a rendered preview label.
// Validate the server row ordering against the exact local draft.
export function customerImportReview(
  input: string,
  labels: string[],
  firstRow = 1,
) {
  const rows = parse("Müşteriler", input);
  if (
    rows.length !== labels.length ||
    !Number.isInteger(firstRow) ||
    firstRow < 1
  )
    throw new Error("Önizlemeyi yenileyin.");
  return rows.map((row, i) => {
    const label = labels[i],
      added = label === "+ " + row.label;
    if (!added && label !== "Mevcut · " + row.label)
      throw new Error("Önizlemeyi yenileyin.");
    if ("fullSalon" in row && row.fullSalon)
      return `${row.fullSalon.rowNumber}. kaynak satırı · ${added ? "Yeni" : "Mevcut"} · ${row.fullSalon.contactReview ? "İletişim incelemesi" : row.c || row.d ? "İletişim var" : "Yalnız işletme CRM"}`;
    const contact = [
      row.c ? "Telefon ••" + row.c.slice(-2) : "",
      row.d ? "E-posta var" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      firstRow +
      i +
      ". satır · " +
      (added ? "Yeni" : "Mevcut") +
      " · " +
      (contact || "İletişim yok · Yalnız işletme CRM")
    );
  });
}
type Preview = {
  businessId: string;
  sheet: Sheet;
  input: string;
  groups?: { title: string; items: string[] }[];
  labels: string[];
  count: number;
  digest?: string;
  shifts?: { snapshot: schedule.Schedule; hours: schedule.Hour[] }[];
};
function endpoint(b: string) {
  if (!resourceId(b)) throw new Error("İşletme seçin.");
  return "/businesses/" + b;
}
const hoursIdentity = (list: schedule.Hour[]) =>
  list
    .map((h) => [h.dayOfWeek, h.startTime, h.endTime, h.isActive].join("/"))
    .sort()
    .join("|");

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
      typeof result.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(result.digest) ||
      !Array.isArray(result.add) ||
      result.add.length !== rows.length ||
      result.add.some((v) => typeof v !== "boolean")
    )
      throw new Error("Önizleme doğrulanamadı.");
    const groups = new Map<
      string,
      { name: string; added: number; items: string[] }
    >();
    if (sheet === "Uzmanlık") {
      rows.forEach(({ a, b }, i) => {
        const id = key(a);
        const group = groups.get(id) ?? {
          name: a,
          added: 0,
          items: [] as string[],
        };
        if (result.add[i]) group.added++;
        group.items.push((result.add[i] ? "+ " : "Mevcut · ") + b);
        groups.set(id, group);
      });
    }
    return {
      businessId,
      sheet,
      input,
      groups: groups.size
        ? Array.from(groups.values(), (g) => ({
            title:
              g.name +
              " · " +
              g.added +
              " yeni · " +
              (g.items.length - g.added) +
              " mevcut",
            items: g.items,
          }))
        : undefined,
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
    if (
      snapshot.legacyHours ||
      (snapshot.hours.length &&
        hoursIdentity(snapshot.hours) !== hoursIdentity(hours))
    )
      throw new Error(
        m.displayName + " · Mevcut planı vardiya ekranından düzenleyin.",
      );
    // Keep matching existing schedules in the reviewed set as well. They
    // are never rewritten, but may become stale before the actual import.
    shifts.push({ snapshot, hours });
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
    count: shifts.reduce(
      (n, x) => n + (x.snapshot.hours.length ? 0 : x.hours.length),
      0,
    ),
  };
}
export async function apply(api: Api, b: string, plan: Preview) {
  if (plan.businessId !== b || !plan.count)
    throw new Error("Önizlemeyi yenileyin.");
  if (plan.shifts) {
    const shifts = plan.shifts;
    const pending = shifts.filter(({ snapshot }) => !snapshot.hours.length);
    if (
      plan.sheet !== "Vardiyalar" ||
      !shifts.length ||
      new Set(shifts.map(({ snapshot }) => snapshot.staffId)).size !==
        shifts.length ||
      pending.reduce((total, { hours }) => total + hours.length, 0) !==
        plan.count ||
      shifts.some(
        ({ snapshot, hours }) =>
          snapshot.businessId !== b ||
          snapshot.legacyHours ||
          (snapshot.hours.length > 0 &&
            hoursIdentity(snapshot.hours) !== hoursIdentity(hours)) ||
          !hours.length,
      )
    )
      throw new Error("Önizlemeyi yenileyin.");
    for (const { hours } of shifts) schedule.validateHours(hours);
    if (shifts.length > 1) {
      // Never fall back to sequential writes after an ambiguous batch response.
      const response = await api.request<{
        businessId: string;
        count: number;
        schedules: unknown[];
      }>(endpoint(b) + "/staff-schedule/import/confirm", "POST", {
        expectedCount: plan.count,
        entries: shifts.map(({ snapshot, hours }) => ({
          staffId: snapshot.staffId,
          expectedRevision: snapshot.revision,
          hours: schedule
            .validateHours(hours)
            .map(({ dayOfWeek, startTime, endTime, isActive }) => ({
              dayOfWeek,
              startTime,
              endTime,
              isActive,
            })),
        })),
      });
      if (
        response.businessId !== b ||
        response.count !== plan.count ||
        !Array.isArray(response.schedules) ||
        response.schedules.length !== shifts.length
      )
        throw new Error("Aktarım sonucu doğrulanamadı; yeniden önizleyin.");
      const verified = new Set<string>();
      for (const raw of response.schedules) {
        const staffId = (raw as { staffId?: unknown } | null)?.staffId;
        const reviewed = shifts.find(
          ({ snapshot }) => snapshot.staffId === staffId,
        );
        if (!reviewed || verified.has(reviewed.snapshot.staffId))
          throw new Error("Aktarım sonucu doğrulanamadı; yeniden önizleyin.");
        const next = schedule.parseSchedule(
          raw,
          b,
          reviewed.snapshot.staffId,
          reviewed.snapshot.timezone,
        );
        if (
          next.legacyHours ||
          hoursIdentity(next.hours) !== hoursIdentity(reviewed.hours)
        )
          throw new Error("Aktarım sonucu doğrulanamadı; yeniden önizleyin.");
        verified.add(next.staffId);
      }
    } else {
      const { snapshot, hours } = pending[0]!;
      await schedule.writeHours(api, b, snapshot, hours);
    }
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

// Recovery is tied to the exact reviewed actor/tenant operation on the
// server. It never carries the original import rows or retries a write.
export type ImportReceipt = Pick<
  Preview,
  "businessId" | "sheet" | "digest" | "count"
>;

export async function reconcile(api: Api, b: string, plan: ImportReceipt) {
  if (
    plan.businessId !== b ||
    plan.sheet === "Vardiyalar" ||
    !sheets.includes(plan.sheet) ||
    !plan.digest ||
    !/^[a-f0-9]{64}$/.test(plan.digest) ||
    !Number.isInteger(plan.count) ||
    plan.count < 1 ||
    plan.count > limit(plan.sheet)
  )
    throw new Error("Aktarım doğrulaması için önizleme gerekli.");
  const response = await api.request<{
    businessId: string;
    sheet: Sheet;
    digest: string;
    state: "CONFIRMED" | "UNVERIFIED";
    count?: number;
  }>(endpoint(b) + "/setup-import/receipt", "POST", {
    sheet: plan.sheet,
    digest: plan.digest,
  });
  if (
    response.businessId !== b ||
    response.sheet !== plan.sheet ||
    response.digest !== plan.digest ||
    (response.state !== "CONFIRMED" && response.state !== "UNVERIFIED") ||
    (response.state === "CONFIRMED" && response.count !== plan.count)
  )
    throw new Error("Aktarım doğrulaması eşleşmedi.");
  return response.state === "CONFIRMED";
}

export type ImportHistoryEntry = {
  digest: string;
  createdAt: string;
  count: number;
  reviewed: number | null;
};
export async function readImportHistory(
  api: Api,
  businessId: string,
  sheet: Sheet,
) {
  if (!sheets.includes(sheet) || sheet === "Vardiyalar")
    throw new Error("Bu sayfa için güncel vardiyaları önizleyin.");
  const page = await api.request<{
    businessId: string;
    sheet: Sheet;
    items: ImportHistoryEntry[];
    more: boolean;
  }>(
    endpoint(businessId) +
      "/setup-import/receipts?sheet=" +
      encodeURIComponent(sheet),
  );
  if (
    page?.businessId !== businessId ||
    page.sheet !== sheet ||
    !Array.isArray(page.items) ||
    page.items.length > 5 ||
    typeof page.more !== "boolean" ||
    (page.more && page.items.length !== 5)
  )
    throw new Error("Aktarım kapsamı doğrulanamadı.");
  const seen = new Set<string>();
  const items = page.items.map((item) => {
    if (
      !item ||
      typeof item.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(item.digest) ||
      seen.has(item.digest) ||
      !Number.isInteger(item.count) ||
      item.count < 1 ||
      item.count > limit(sheet) ||
      (item.reviewed !== null &&
        (!Number.isInteger(item.reviewed) ||
          item.reviewed < item.count ||
          item.reviewed > limit(sheet))) ||
      typeof item.createdAt !== "string" ||
      !Number.isFinite(Date.parse(item.createdAt)) ||
      new Date(item.createdAt).toISOString() !== item.createdAt
    )
      throw new Error("Aktarım kaydı doğrulanamadı.");
    seen.add(item.digest);
    return {
      digest: item.digest,
      createdAt: item.createdAt,
      count: item.count,
      reviewed: item.reviewed,
    };
  });
  return { items, more: page.more };
}

export async function readFullSalonStatus(api: Api, b: string) {
  const r = await api.request<{
    businessId: string;
    total: number;
    imported: number;
    active: number;
    contactReview: number;
    missingRows: number[];
  }>(endpoint(b) + "/setup-import/full-salon/status");
  if (
    r.businessId !== b ||
    ![r.total, r.imported, r.active, r.contactReview].every(
      (v) => Number.isInteger(v) && v >= 0,
    ) ||
    r.total > 1000 ||
    r.imported > r.total ||
    r.active > r.imported ||
    r.contactReview > r.imported ||
    !Array.isArray(r.missingRows) ||
    r.missingRows.length !== r.total - r.imported ||
    new Set(r.missingRows).size !== r.missingRows.length ||
    r.missingRows.some((v) => !Number.isInteger(v) || v < 1 || v > r.total)
  )
    throw new Error("Full Salon mutabakatı doğrulanamadı.");
  return r;
}
