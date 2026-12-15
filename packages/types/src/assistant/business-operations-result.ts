export type BusinessAssistantDestination =
  | "appointments"
  | "customers"
  | "recovery"
  | "inventory"
  | "finance"
  | "contribution";

export const businessAssistantDestinationLabels: Record<
  BusinessAssistantDestination,
  string
> = {
  appointments: "Randevuları aç",
  customers: "Müşterileri aç",
  recovery: "Geri kazanım adaylarına git",
  contribution: "Hizmet katkısını incele",
  inventory: "Ürün ve stok kayıtlarını aç",
  finance: "Finansal tahmini aç",
};

type OperationsTool = "inventory.low_stock" | "financial.forecast_summary";

const units: Readonly<Record<string, string>> = {
  UNIT: "adet",
  ML: "ml",
  G: "g",
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function businessOperationsResult(tool: OperationsTool, value: unknown) {
  const result = record(value);
  if (!result || typeof result.hasMore !== "boolean") return null;
  const rows: string[] = [];

  if (tool === "inventory.low_stock") {
    if (!Array.isArray(result.products) || result.products.length > 20)
      return null;
    for (const item of result.products) {
      const row = record(item);
      if (
        !row ||
        typeof row.name !== "string" ||
        !row.name.trim() ||
        typeof row.unit !== "string" ||
        !Object.hasOwn(units, row.unit) ||
        typeof row.quantity !== "number" ||
        !Number.isFinite(row.quantity) ||
        row.quantity < 0 ||
        row.quantity >= 1e12 ||
        (row.unit === "UNIT" && !Number.isInteger(row.quantity)) ||
        (row.minimumShortfall !== undefined &&
          (typeof row.minimumShortfall !== "string" ||
            !/^\d{1,12}(?:\.\d{1,3})?$/.test(row.minimumShortfall)))
      )
        return null;
      const stock =
        row.quantity === 0
          ? "Stok tükendi"
          : `${row.quantity.toLocaleString("tr-TR", { maximumFractionDigits: 3 })} ${units[row.unit]}`;
      const shortfall =
        typeof row.minimumShortfall === "string" && row.minimumShortfall !== "0"
          ? ` · Stok eşiğine ${row.minimumShortfall.replace(".", ",")} ${units[row.unit]} eksik`
          : "";
      rows.push(`${row.name} · ${stock}${shortfall}`);
    }
    return {
      title: "Stok eşiğine ulaşan ürünler",
      empty: "Aktif ürünlerde düşük stok uyarısı yok.",
      detail: result.hasMore ? "İlk 20 ürün gösteriliyor." : null,
      destination: "inventory" as const,
      rows,
    };
  }

  if (
    result.horizonDays !== 30 ||
    !Array.isArray(result.currencies) ||
    result.currencies.length > 20
  )
    return null;
  const seen = new Set<string>();
  for (const item of result.currencies) {
    const row = record(item);
    if (
      !row ||
      typeof row.currency !== "string" ||
      !/^[A-Z]{3}$/.test(row.currency) ||
      seen.has(row.currency)
    )
      return null;
    seen.add(row.currency);
    let status: string;
    if (row.status === "INSUFFICIENT_DATA") {
      status = "Gelir tahmini için yeterli kayıt yok.";
    } else if (row.status !== "AVAILABLE") {
      return null;
    } else if (row.expenseStatus === "INSUFFICIENT_DATA") {
      status = "Gelir tahmini hesaplanabildi. Gider kaydı yetersiz.";
    } else if (row.expenseStatus === "NEGATIVE") {
      status = "Kayıtlı giderler tahmini net geliri aşıyor.";
    } else if (row.expenseStatus === "NON_NEGATIVE") {
      status = "Tahmini net gelir kayıtlı giderleri karşılıyor.";
    } else {
      return null;
    }
    rows.push(`${row.currency} · ${status}`);
  }
  return {
    title: "30 günlük gelir ve kayıtlı gider görünümü",
    empty: "Tahmin için yeterli geçmiş kayıt yok.",
    detail: result.hasMore
      ? "İlk 20 para birimi gösteriliyor. Hesaplama geçmiş kayıtlara dayanır ve kayıtların eksiksizliği doğrulanmamıştır."
      : "Hesaplama geçmiş kayıtlara dayanır ve kayıtların eksiksizliği doğrulanmamıştır.",
    destination: "finance" as const,
    rows,
  };
}
