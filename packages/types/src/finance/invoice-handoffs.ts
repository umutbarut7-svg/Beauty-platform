import type { MvpApiClient } from "../mvp-client.js";
import { validDay } from "./daily-close.js";
import { currencyCode, minor, object, resourceId } from "./financial-cash.js";

type Scope = { businessId: string; ticketId: string };
type External = { reference: string; issuedDay: string; amountMinor: string };
type Reconciliation = "PENDING" | "MATCHED" | "DIFFERENT";

export type InvoiceHandoff = {
  ticketId: string;
  currency: string;
  totalMinor: string;
  lines: { title: string; quantity: number; unitMinor: string }[];
  external: External | null;
  reconciliation: Reconciliation;
  saleChanged: boolean;
};

export const reconciliationLabels: Record<Reconciliation, string> = {
  PENDING: "Düzenleme kaydı bekleniyor",
  MATCHED: "Bildirilen tutar eşleşiyor",
  DIFFERENT: "Muhasebe kontrolü gerekiyor",
};

function path(scope: Scope) {
  if (!resourceId(scope.businessId) || !resourceId(scope.ticketId))
    throw new Error("Geçersiz adisyon.");
  return `/businesses/${scope.businessId}/financial/invoice-handoffs`;
}

function parseExternal(input: unknown): External {
  const row = object(input);
  if (
    typeof row.reference !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9-]{7,63}$/.test(row.reference.trim()) ||
    !validDay(row.issuedDay)
  )
    throw new Error("Geçersiz belge numarası veya düzenleme tarihi.");
  const amountMinor = minor(row.amountMinor);
  if (!/^[1-9]\d{0,17}$/.test(amountMinor))
    throw new Error("Belge tutarı sıfırdan büyük olmalıdır.");
  return {
    reference: row.reference.trim(),
    issuedDay: row.issuedDay,
    amountMinor,
  };
}

function parse(input: unknown, scope: Scope): InvoiceHandoff {
  const row = object(input);
  if (
    row.ticketId !== scope.ticketId ||
    !Array.isArray(row.lines) ||
    typeof row.saleChanged !== "boolean"
  )
    throw new Error("Geçersiz fatura hazırlığı kaydı.");
  const totalMinor = minor(row.totalMinor);
  const external = row.external === null ? null : parseExternal(row.external);
  const reconciliation: Reconciliation = external
    ? !row.saleChanged && BigInt(external.amountMinor) === BigInt(totalMinor)
      ? "MATCHED"
      : "DIFFERENT"
    : "PENDING";
  if (row.reconciliation !== reconciliation)
    throw new Error("Fatura tutarı mutabakat sonucu geçersiz.");
  const lines = row.lines.map((input: unknown) => {
    const line = object(input);
    if (
      typeof line.title !== "string" ||
      typeof line.quantity !== "number" ||
      !Number.isSafeInteger(line.quantity) ||
      line.quantity <= 0
    )
      throw new Error("Geçersiz adisyon satırı.");
    return {
      title: line.title,
      quantity: line.quantity,
      unitMinor: minor(line.unitMinor),
    };
  });
  return {
    ticketId: scope.ticketId,
    currency: currencyCode(row.currency),
    totalMinor,
    lines,
    external,
    reconciliation,
    saleChanged: row.saleChanged,
  };
}

export async function read(api: Pick<MvpApiClient, "request">, scope: Scope) {
  const result = await api.request<unknown>(
    path(scope) + "?" + new URLSearchParams({ ticketId: scope.ticketId }),
  );
  const { handoff } = object(result);
  return handoff === null ? null : parse(handoff, scope);
}

export async function prepare(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
) {
  const result = await api.request<unknown>(path(scope), "POST", {
    ticketId: scope.ticketId,
  });
  return parse(result, scope);
}

export async function recordIssued(
  api: Pick<MvpApiClient, "request">,
  scope: Scope,
  input: { reference: string; issuedDay: string; amountLira: string },
) {
  const amount = /^(\d{1,15})(?:[,.](\d{1,2}))?$/.exec(input.amountLira.trim());
  if (!amount) throw new Error("Düzenlenen belge tutarını TL olarak girin.");
  const amountMinor = String(
    BigInt(amount[1]!) * 100n + BigInt((amount[2] ?? "").padEnd(2, "0")),
  );
  const result = await api.request<unknown>(
    path(scope) + "/" + scope.ticketId + "/issued",
    "POST",
    parseExternal({
      reference: input.reference,
      issuedDay: input.issuedDay,
      amountMinor,
    }),
  );
  return parse(result, scope);
}

export function accountantCsv(handoff: InvoiceHandoff) {
  const cell = (value: string) => {
    const safe = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value)
      ? "'" + value
      : value;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  return (
    [
      [
        "Adisyon",
        "Hizmet / ürün",
        "Adet",
        "Birim tutar (kuruş)",
        "Adisyon toplamı (kuruş)",
        "Para birimi",
        "Belge numarası",
        "Düzenleme tarihi",
        "Bildirilen tutar (kuruş)",
        "Mutabakat",
        "Adisyon değişikliği",
      ],
      ...handoff.lines.map((line, index) => [
        handoff.ticketId,
        line.title,
        String(line.quantity),
        line.unitMinor,
        index === 0 ? handoff.totalMinor : "",
        handoff.currency,
        handoff.external?.reference ?? "",
        handoff.external?.issuedDay ?? "",
        index === 0 ? (handoff.external?.amountMinor ?? "") : "",
        reconciliationLabels[handoff.reconciliation],
        handoff.saleChanged ? "Muhasebeci kontrolü gerekli" : "",
      ]),
    ]
      .map((row) => row.map(cell).join(","))
      .join("\r\n") + "\r\n"
  );
}
