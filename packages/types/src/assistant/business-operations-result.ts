export type BusinessAssistantDestination =
  | "appointments"
  | "customers"
  | "recovery"
  | "inventory"
  | "finance"
  | "daily-close"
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
  "daily-close": "Gün sonu mutabakatını aç",
};

type OperationsTool =
  | "inventory.low_stock"
  | "financial.forecast_summary"
  | "financial.daily_close_status";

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
  if (tool === "financial.daily_close_status") {
    if (
      !result ||
      typeof result.day !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(result.day) ||
      typeof result.netExpenseRecorded !== "boolean"
    )
      return null;
    const counts = [
      [result.open, "açık kasa"],
      [result.balanced, "farksız kapanış"],
      [result.discrepancy, "sayım farkı olan kapanış"],
    ] as const;
    const rows: string[] = [];
    for (const [count, label] of counts) {
      if (
        typeof count !== "number" ||
        !Number.isSafeInteger(count) ||
        count < 0
      )
        return null;
      if (count) rows.push(count + " " + label);
    }
    return {
      title: "Gün sonu kasa kontrolü · " + result.day,
      rows,
      empty: "Bu işletme günü için kasa vardiyası yok.",
      detail: result.netExpenseRecorded
        ? "Gün sonu raporunda net işletme gideri var."
        : null,
      destination: "daily-close" as const,
    };
  }
  if (!result || typeof result.hasMore !== "boolean") return null;
  const rows: string[] = [];

  if (tool === "inventory.low_stock") {
    if (!Array.isArray(result.products) || result.products.length > 20)
      return null;
    let depleted = 0;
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
            !/^\d{1,12}(?:\.\d{1,3})?$/.test(row.minimumShortfall) ||
            (row.unit === "UNIT" &&
              !Number.isInteger(Number(row.minimumShortfall)))))
      )
        return null;
      if (row.quantity === 0) depleted++;
      const stock =
        row.quantity === 0
          ? "Stok tükendi"
          : `${row.quantity.toLocaleString("tr-TR", { maximumFractionDigits: 3 })} ${units[row.unit]}`;
      const shortfall =
        typeof row.minimumShortfall === "string" &&
        Number(row.minimumShortfall) > 0
          ? ` · Stok eşiğine ${row.minimumShortfall.replace(".", ",")} ${units[row.unit]} eksik`
          : "";
      rows.push(`${row.name} · ${stock}${shortfall}`);
    }
    return {
      title: "Stok eşiğine ulaşan ürünler",
      empty: "Aktif ürünlerde düşük stok uyarısı yok.",
      detail:
        [
          result.hasMore ? "İlk 20 ürün gösteriliyor." : "",
          depleted
            ? `Listede ${depleted} ürün tükendi. Önce bu ürünlerin bekleyen siparişlerini kontrol edin.`
            : "",
          rows.length
            ? "Teklif istemeden önce açık siparişleri ve planlanan sarfı ihtiyaç listesiyle karşılaştırın."
            : "",
        ]
          .filter(Boolean)
          .join(" ") || null,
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
  const risks: string[] = [];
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
      risks.push(row.currency);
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
    detail: [
      result.hasMore ? "İlk 20 para birimi gösteriliyor." : "",
      risks.length
        ? `${risks.join(", ")} için gider kayıtlarını, iadeleri ve tahsilatları ayrı ayrı kontrol edin.`
        : "",
      "Hesaplama geçmiş kayıtlara dayanır ve kayıtların eksiksizliği doğrulanmamıştır.",
    ]
      .filter(Boolean)
      .join(" "),
    destination: "finance" as const,
    rows,
  };
}
