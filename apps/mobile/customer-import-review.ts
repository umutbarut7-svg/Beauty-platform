import { salonImport } from "@beauty-platform/types";

// Do not reconstruct contact details from a display label. A name may itself
// contain the separator, and a spreadsheet cell may contain unexpected data.
export function customerImportReview(input: string, labels: string[]) {
  const rows = salonImport.parse("Müşteriler", input);
  if (rows.length !== labels.length) throw new Error("Önizlemeyi yenileyin.");
  return rows.map((row, i) => {
    const label = labels[i];
    const added = label === "+ " + row.label;
    if (!added && label !== "Mevcut · " + row.label)
      throw new Error("Önizlemeyi yenileyin.");
    const contact = [
      row.c ? "Telefon ••" + row.c.slice(-2) : "",
      row.d ? "E-posta var" : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return (
      i +
      1 +
      ". satır · " +
      (added ? "Yeni" : "Mevcut") +
      " · " +
      (contact || "İletişim yok · Yalnız işletme CRM")
    );
  });
}
