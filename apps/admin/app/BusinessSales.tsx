"use client";
import { ProductOrders } from "./ProductOrders";
import { ProductBarcodeCapture } from "./ProductBarcodeCapture";
import { businessToday } from "./business-contract";
import { InvoiceHandoff } from "./InvoiceHandoff";
import { ApiError } from "@beauty-platform/types";
import { useEffect, useRef, useState } from "react";
import { BusinessStaffFinance } from "./BusinessStaffFinance";
import {
  businessAppointments as a,
  appointmentCollection as col,
  salesTicket as t,
  salesRecovery as r,
  ticketReturn as tr,
  financialCash as c,
  formatMinorUnits,
  type MvpApiClient,
} from "@beauty-platform/types";
export type SaleAppointmentEntry = {
  appointment: a.DayAppointment;
  revision: number;
};
export type SaleCustomerEntry = {
  businessId: string;
  customerId: string;
  ticketId?: string;
  revision: number;
};
type Props = {
  retailEntry?: SaleCustomerEntry;
  appointmentEntry?: SaleAppointmentEntry;
  api: MvpApiClient;
  businessId: string;
  actorId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const methodNames: Record<col.Method, string> = {
  CASH: "Nakit",
  POS: "POS",
  BANK_TRANSFER: "Havale",
};
const money = (n: string, z = "TRY") =>
  z === "TRY" ? formatMinorUnits(n, z) : n + " " + z + " (alt birim)";
const describe = (v: r.SalesCommand) => {
  if (v.kind === "collection")
    return (
      "Tahsilat · " +
      methodNames[v.method] +
      " · " +
      money(v.amountMinor) +
      " · " +
      v.saleId
    );
  if (v.kind === "ticket")
    return (
      (v.appointmentId ? "Randevu " + v.appointmentId : "Perakende") +
      " · " +
      (v.discountPercent
        ? "%" + v.discountPercent + " adisyon indirimi · "
        : "") +
      v.products.length +
      " ürün · " +
      money(
        v.products
          .reduce(
            (sum, p) =>
              sum +
              BigInt(p.quantity) *
                BigInt(
                  t.discountedUnit(
                    p.expectedUnitAmountMinor,
                    v.discountPercent,
                  ),
                ),
            0n,
          )
          .toString(),
      ) +
      " ürün bedeli · Müşteri " +
      (v.businessCustomerId ?? "—")
    );
  if (v.kind === "return")
    return (
      "İade · " +
      v.ticketId +
      " · Satır " +
      v.position +
      " · " +
      v.quantity +
      " adet · " +
      money(
        v.allocations
          .reduce((n, p) => n + BigInt(p.amountMinor), 0n)
          .toString(),
      ) +
      " · İptal " +
      money(v.waivedMinor) +
      " · Stok " +
      (v.restock ? "Evet" : "Hayır") +
      " · " +
      v.reason
    );
  if (v.kind === "staff-rate")
    return (
      "Komisyon oranı · " +
      v.staffId +
      " · %" +
      (v.basisPoints / 100).toFixed(2) +
      " · " +
      v.reason
    );
  if (v.kind === "staff-commission")
    return "Komisyon · " + v.staffId + " · " + v.appointmentId;
  if (v.kind === "staff-bonus")
    return (
      "Prim · " + v.staffId + " · " + money(v.amountMinor) + " · " + v.reason
    );
  return (
    "Personel ödemesi · " +
    v.staffId +
    " · " +
    v.earningId +
    " · " +
    money(v.amountMinor) +
    " · " +
    methodNames[v.method] +
    " · " +
    v.reference
  );
};
export function BusinessSales({
  api,
  businessId,
  actorId,
  timezone,
  appointmentEntry,
  retailEntry,
  busy,
  run,
}: Props) {
  const [journal, setJournal] = useState<Awaited<
      ReturnType<typeof r.readSalesRecovery>
    > | null>(null),
    [notice, setNotice] = useState("");
  const [day, setDay] = useState(() => businessToday(timezone)),
    [appointments, setAppointments] = useState<Awaited<
      ReturnType<typeof a.readAppointmentDay>
    > | null>(null);
  const [retail, setRetail] = useState<Awaited<
    ReturnType<typeof t.readRetailTickets>
  > | null>(null);
  const [scope, setScope] = useState<col.CollectionScope | null>(null),
    [data, setData] = useState<col.CollectionSnapshot | null>(null);
  const [mode, setMode] = useState<"appointment" | "retail" | "new-retail">(
    "appointment",
  );
  const [products, setProducts] = useState<Awaited<
      ReturnType<typeof t.readSaleProducts>
    > | null>(null),
    [counts, setCounts] = useState<Record<string, string>>({});
  const [search, setSearch] = useState(""),
    [customers, setCustomers] = useState<Awaited<
      ReturnType<typeof t.searchSaleCustomers>
    > | null>(null),
    [customer, setCustomer] = useState<t.SaleCustomer | null>(null);
  const [fixedCustomerId, setFixedCustomerId] = useState<string | null>(null);
  const [discount, setDiscount] = useState("");
  const [sku, setSku] = useState("");
  const skuEpoch = useRef(0);
  useEffect(
    () => () => {
      skuEpoch.current++;
    },
    [api, businessId, actorId],
  );
  const [amount, setAmount] = useState(""),
    [method, setMethod] = useState<col.Method | "">("");
  const [draft, setDraft] = useState<{
    requestId: string;
    command: r.SalesCommand;
  } | null>(null);
  const [staffRevision, setStaffRevision] = useState(0);
  const [evidence, setEvidence] = useState<tr.RefundEvidence | null>(null),
    [returnPosition, setReturnPosition] = useState<number | null>(null),
    [returnQuantity, setReturnQuantity] = useState("1"),
    [returnReason, setReturnReason] = useState(""),
    [restock, setRestock] = useState(false),
    [refundAmounts, setRefundAmounts] = useState<Record<string, string>>({});
  function clearReturn() {
    setEvidence(null);
    setReturnPosition(null);
    setReturnQuantity("1");
    setReturnReason("");
    setRestock(false);
    setRefundAmounts({});
  }
  const appliedEntry = useRef<number | null>(null);
  const appliedRetailEntry = useRef<number | null>(null);
  useEffect(() => {
    if (!retailEntry) {
      appliedRetailEntry.current = null;
      return;
    }
    if (busy || appliedRetailEntry.current === retailEntry.revision) return;
    appliedRetailEntry.current = retailEntry.revision;
    if (retailEntry.businessId !== businessId) return;
    if (draft || evidence) {
      setNotice(
        "Önce açık işlem hazırlığını tamamlayın ya da kapatın; ardından müşteri kartından tekrar açın.",
      );
      return;
    }
    void run(async () => {
      setMode(retailEntry.ticketId !== undefined ? "retail" : "new-retail");
      setJournal(null);
      clearSale();
      setNotice("Müşteri ve bekleyen finansal işlemler doğrulanıyor.");
      if (retailEntry.ticketId !== undefined) {
        const next = {
          businessId,
          retail: true as const,
          ticketId: retailEntry.ticketId,
          expectedCustomerId: retailEntry.customerId,
        };
        setScope(next);
        const [records, currentJournal] = await Promise.all([
          col.readAppointmentCollection(api, next),
          r.readSalesRecovery(api, businessId, actorId),
        ]);
        setData(records);
        setJournal(currentJournal);
        setNotice("");
        return;
      }
      setFixedCustomerId(retailEntry.customerId);
      const [verified, currentJournal] = await Promise.all([
        t.readSaleCustomer(api, businessId, retailEntry.customerId),
        r.readSalesRecovery(api, businessId, actorId),
      ]);
      setCustomer(verified);
      setJournal(currentJournal);
      setNotice("");
    });
  }, [retailEntry, busy]);

  useEffect(() => {
    if (!appointmentEntry) {
      appliedEntry.current = null;
      return;
    }
    if (busy || appliedEntry.current === appointmentEntry.revision) return;
    appliedEntry.current = appointmentEntry.revision;
    const appointment = appointmentEntry.appointment;
    if (
      appointment.businessId !== businessId ||
      appointment.status !== "COMPLETED"
    )
      return;
    if (draft || evidence) {
      setNotice(
        "Önce açık tahsilat veya iade hazırlığını tamamlayın ya da kapatın.",
      );
      return;
    }
    void run(async () => {
      setMode("appointment");
      setJournal(null);
      setNotice("");
      clearSale();
      const next = { businessId, appointmentId: appointment.id };
      setScope(next);
      const [records, currentJournal] = await Promise.all([
        col.readAppointmentCollection(api, next),
        r.readSalesRecovery(api, businessId, actorId),
      ]);
      setData(records);
      setJournal(currentJournal);
    });
  }, [appointmentEntry, busy]);
  const writable =
    !!journal && !journal.pending && !journal.blockedByOtherDomain;
  const btn = (label: string, fn: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {label}
    </button>
  );
  function clearSale() {
    skuEpoch.current++;
    setSku("");
    setFixedCustomerId(null);
    setDiscount("");
    clearReturn();
    setScope(null);
    setData(null);
    setProducts(null);
    setCounts({});
    setDraft(null);
    setAmount("");
    setMethod("");
    setCustomers(null);
    setCustomer(null);
    setSearch("");
  }
  async function reloadJournal() {
    skuEpoch.current++;
    setSku("");
    setStaffRevision((v) => v + 1);
    clearReturn();
    setJournal(null);
    setDraft(null);
    setData(null);
    setProducts(null);
    setCounts({});
    setNotice(
      "Bekleyen satışlar kontrol ediliyor. Doğrulama bitene kadar yeni kayıt yapılamaz.",
    );
    setJournal(await r.readSalesRecovery(api, businessId, actorId));
    setNotice("");
  }
  async function loadAppointments(more = false) {
    const old = more ? appointments : null;
    if (more && !old?.nextCursor) return;
    clearSale();
    setAppointments(null);
    const next = await a.readAppointmentDay(
      api,
      businessId,
      day,
      timezone,
      old?.nextCursor ?? undefined,
    );
    const seen = new Set(old?.items.map((x) => x.id) ?? []);
    setAppointments({
      items: [
        ...(old?.items ?? []),
        ...next.items.filter((x) => !seen.has(x.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  async function loadRetail(more = false) {
    const old = more ? retail : null;
    if (more && !old?.nextCursor) return;
    clearSale();
    setRetail(null);
    const next = await t.readRetailTickets(
      api,
      businessId,
      old?.nextCursor ?? undefined,
    );
    const seen = new Set(old?.items.map((x) => x.id) ?? []);
    setRetail({
      items: [
        ...(old?.items ?? []),
        ...next.items.filter((x) => !seen.has(x.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  async function selectSale(next: col.CollectionScope) {
    clearSale();
    setScope(next);
    setData(await col.readAppointmentCollection(api, next));
  }
  async function loadProducts(more = false) {
    skuEpoch.current++;
    const old = more ? products : null;
    if (more && !old?.nextCursor) return;
    if (!more) {
      setProducts(null);
      setCounts({});
    }
    setDraft(null);
    if (fixedCustomerId !== null) {
      setCustomer(null);
      setCustomer(await t.readSaleCustomer(api, businessId, fixedCustomerId));
    }
    const next = await t.readSaleProducts(
      api,
      businessId,
      old?.nextCursor ?? undefined,
    );
    const seen = new Set(old?.products.map((p) => p.productId) ?? []);
    setProducts({
      products: [
        ...(old?.products ?? []),
        ...next.products.filter((p) => !seen.has(p.productId)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  async function findSku(code: string) {
    if (
      !writable ||
      draft ||
      evidence ||
      !(
        mode === "new-retail" ||
        (scope && !scope.retail && data?.currency === "TRY" && !data.ticket)
      )
    )
      return;
    const current = ++skuEpoch.current;
    setSku(code);
    const fixed =
      fixedCustomerId !== null && customer?.id !== fixedCustomerId
        ? await t.readSaleCustomer(api, businessId, fixedCustomerId)
        : null;
    if (current !== skuEpoch.current) return;
    const result = await t.readSaleProductBySku(api, businessId, code);
    if (current !== skuEpoch.current) return;
    if (fixed) setCustomer(fixed);
    if (result.status === "AVAILABLE") {
      const next = t.mergeSaleBarcodeQuote(
        products?.products ?? [],
        counts,
        result.quote,
      );
      setProducts({
        products: next.products,
        nextCursor: products?.nextCursor ?? null,
      });
      setCounts(next.counts);
      setSku("");
      setNotice(
        next.review
          ? "Ürün bilgisi değişti. Güncel fiyat ve adedi kontrol edin."
          : "Ürün adisyon taslağına alındı. Satış henüz kaydedilmedi.",
      );
    } else {
      if (result.status === "UNAVAILABLE") {
        setProducts(
          (old) =>
            old && {
              ...old,
              products: old.products.filter(
                (p) => p.productId !== result.productId,
              ),
            },
        );
        setCounts((old) => ({ ...old, [result.productId]: "" }));
      }
      setNotice(
        result.status === "NOT_FOUND"
          ? "Barkod veya ürün kodu bulunamadı."
          : "Ürün satılamıyor. Birim, fiyat ve stok durumunu kontrol edin.",
      );
    }
  }
  function prepareTicket() {
    if (!writable || draft || !products) return;
    try {
      const appointmentId = scope && !scope.retail ? scope.appointmentId : null;
      if (!appointmentId && mode !== "new-retail")
        throw new Error("Satış seçin.");
      if (
        mode === "new-retail" &&
        fixedCustomerId !== null &&
        customer?.id !== fixedCustomerId
      )
        throw new Error("Müşteri kaydı doğrulanamadı.");
      const selected = products.products
        .filter((p) => counts[p.productId]?.trim())
        .map((p) => t.selectProduct(p, counts[p.productId]!.trim()));
      t.validateSelections(selected, !appointmentId);
      const command = r.parseSalesCommand({
        kind: "ticket",
        appointmentId,
        businessCustomerId: appointmentId ? null : (customer?.id ?? null),
        products: selected,
        ...t.ticketDiscount(discount),
      });
      setDraft({ requestId: crypto.randomUUID(), command });
      setDiscount("");
      setNotice("");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Ürün seçimi geçersiz.",
      );
    }
  }
  function prepareCollection(full = false) {
    if (!method) return;
    if (!writable || draft || !scope || !data || data.currency !== "TRY")
      return;
    try {
      const value = full ? data.remainingMinor : c.tryMinor(amount, true);
      if (BigInt(value) <= 0n) return;
      if (BigInt(value) > BigInt(data.remainingMinor))
        throw new Error("Tutar kalan tahsilatı aşamaz.");
      setDraft({
        requestId: crypto.randomUUID(),
        command: r.parseSalesCommand({
          kind: "collection",
          saleId: scope.retail ? scope.ticketId : scope.appointmentId,
          retail: !!scope.retail,
          method,
          amountMinor: value,
        }),
      });
      setMethod("");
      setNotice("");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "Tahsilat tutarı geçersiz.",
      );
    }
  }
  async function loadReturn() {
    if (
      !scope ||
      !data?.ticket ||
      data.currency !== "TRY" ||
      !writable ||
      draft
    )
      return;
    const ticketId = data.ticket.id;
    clearReturn();
    setAmount("");
    setMethod("");
    setNotice("");
    setEvidence(await tr.readRefundEvidence(api, scope, ticketId));
  }
  function prepareReturn() {
    if (
      !writable ||
      draft ||
      !evidence ||
      !scope ||
      !data?.ticket ||
      evidence.ticket.id !== data.ticket.id ||
      returnPosition === null
    )
      return;
    try {
      if (
        !/^[1-9]\\d{0,3}$/.test(returnQuantity) ||
        Number(returnQuantity) > 1000
      )
        throw new Error("İade adedini kontrol edin.");
      const requestId = crypto.randomUUID();
      const command: tr.ReturnCommand = {
        requestId,
        position: returnPosition,
        quantity: Number(returnQuantity),
        restock,
        reason: returnReason.trim(),
        allocations: evidence.charges
          .filter((ch) => refundAmounts[ch.id]?.trim())
          .map((ch) => ({
            originalEntryId: ch.id,
            amountMinor: c.tryMinor(refundAmounts[ch.id]!, true),
          })),
      };
      const checked = tr.validateReturn(evidence, command);
      setDraft({
        requestId,
        command: r.parseSalesCommand({
          kind: "return",
          ticketId: evidence.ticket.id,
          position: command.position,
          quantity: command.quantity,
          restock: command.restock,
          reason: command.reason,
          waivedMinor: checked.waivedMinor,
          allocations: command.allocations,
        }),
      });
      setNotice("");
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "İade bilgilerini kontrol edin.",
      );
    }
  }
  async function mutate(
    fn: () => Promise<r.SalesRecovery | void>,
    success: string,
  ) {
    const previous = scope;
    setStaffRevision((v) => v + 1);
    clearReturn();
    setJournal(null);
    setDraft(null);
    setData(null);
    setProducts(null);
    setCounts({});
    setAmount("");
    setMethod("");
    setNotice(
      "Sonuç belirsizse yeni finansal işlem oluşturmayın. Fiziksel ödemeyi tekrarlamayın; sunucu kayıtlarını yenileyin.",
    );
    const receipt = await fn();
    let target = previous;
    if (receipt && receipt.command.kind === "ticket" && receipt.resultId) {
      target = receipt.command.appointmentId
        ? { businessId, appointmentId: receipt.command.appointmentId }
        : {
            businessId,
            ticketId: receipt.resultId,
            retail: true,
            ...(receipt.command.businessCustomerId
              ? { expectedCustomerId: receipt.command.businessCustomerId }
              : {}),
          };
      setFixedCustomerId(null);
      setMode(target.retail ? "retail" : "appointment");
    }
    if (receipt && receipt.command.kind === "collection") {
      target = receipt.command.retail
        ? {
            businessId,
            ticketId: receipt.command.saleId,
            retail: true,
            ...(previous?.retail &&
            previous.ticketId === receipt.command.saleId &&
            previous.expectedCustomerId !== undefined
              ? { expectedCustomerId: previous.expectedCustomerId }
              : {}),
          }
        : { businessId, appointmentId: receipt.command.saleId };
      setFixedCustomerId(null);
      setMode(target.retail ? "retail" : "appointment");
    }
    if (
      receipt &&
      receipt.command.kind === "return" &&
      (!data?.ticket || data.ticket.id !== receipt.command.ticketId)
    )
      target = null;
    if (
      previous?.retail &&
      previous.expectedCustomerId !== undefined &&
      (target?.retail !== true || target.ticketId !== previous.ticketId)
    )
      target = null;
    const next = await r.readSalesRecovery(api, businessId, actorId);
    setJournal(next);
    setScope(target);
    if (target) setData(await col.readAppointmentCollection(api, target));
    setNotice(success);
  }
  const selectedVisit =
    mode === "appointment" && scope && !scope.retail
      ? [appointmentEntry?.appointment, ...(appointments?.items ?? [])].find(
          (x) =>
            x?.businessId === businessId &&
            x.id === scope.appointmentId &&
            x.status === "COMPLETED",
        )
      : undefined;
  const subtotal = products
    ? t.productSubtotal(products.products, counts, discount)
    : null;
  const stepper = (p: t.ProductQuote, step: 1 | -1) => {
    const raw = counts[p.productId] ?? "";
    return (
      <button
        type="button"
        aria-label={p.label + (step === 1 ? " artır" : " azalt")}
        disabled={busy || t.changeQuantity(p, raw, step) === raw}
        onClick={() =>
          setCounts((old) => ({
            ...old,
            [p.productId]: t.changeQuantity(p, old[p.productId] ?? "", step),
          }))
        }
      >
        {step === 1 ? "+" : "−"}
      </button>
    );
  };
  const ticketForm =
    writable &&
    !draft &&
    !evidence &&
    (mode === "new-retail" ||
      (scope && !scope.retail && data?.currency === "TRY" && !data.ticket));
  return (
    <section aria-label="Adisyon ve tahsilat">
      <h3 id="business-sales-heading" tabIndex={-1}>
        Adisyon ve tahsilat
      </h3>
      {scope &&
        !scope.retail &&
        scope.appointmentId === appointmentEntry?.appointment.id && (
          <p>
            {appointmentEntry.appointment.serviceName} ·{" "}
            {appointmentEntry.appointment.customerName ?? "Müşteri"}
          </p>
        )}
      <p>
        Gerçekleşmiş tahsilat kaydıdır. Bankaya veya POS cihazına ödeme talimatı
        gönderilmez.
      </p>
      {btn(
        "Bekleyen ve tamamlanan satış işlemlerini kontrol et",
        reloadJournal,
      )}
      {notice && <p role="status">{notice}</p>}
      {!journal && (
        <p>Yeni tahsilattan önce bekleyen satışları kontrol edin.</p>
      )}
      {journal?.blockedByOtherDomain && (
        <p>Bekleyen kasa işlemini önce kasa yönetiminden çözün.</p>
      )}
      {journal?.pending && (
        <article>
          <h4>Bekleyen finansal işlem</h4>
          <p>{describe(journal.pending.command)}</p>
          <p>
            {journal.pending.status === "DISPATCHED"
              ? "İşlem gönderilmiş olabilir; fiziksel hareketi tekrar yapmayın."
              : "Henüz gönderilmemiş hazırlık."}
          </p>
          {btn("Aynı sunucu kaydıyla doğrula / tamamla", async () => {
            const op = journal.pending!;
            if (
              window.confirm(
                describe(op.command) +
                  " · Yalnızca mevcut kayıt işlenecek. Onaylıyor musunuz?",
              )
            )
              await mutate(
                () => r.resumeSalesRecovery(api, businessId, actorId, op),
                "İşlem makbuzu doğrulandı.",
              );
          })}
          {journal.pending.status === "PREPARED" &&
            btn("Gönderilmemiş hazırlığı iptal et", async () => {
              const op = journal.pending!;
              if (
                window.confirm(
                  "Yalnızca hazırlık iptal edilir. Fiziksel hareket geri alınmaz. Onaylıyor musunuz?",
                )
              )
                await mutate(
                  () => r.cancelSalesRecovery(api, businessId, actorId, op),
                  "Hazırlık iptal edildi.",
                );
            })}
        </article>
      )}
      {!!journal?.completed.length && (
        <>
          <h4>Son tamamlanan kayıtlarınız</h4>
          {journal.completed.map((op) => (
            <p key={op.id}>
              {describe(op.command)} · Kayıt: {op.resultId}
            </p>
          ))}
        </>
      )}
      <label>
        Satış türü
        <select
          disabled={busy || !!draft}
          value={mode}
          onChange={(e) => {
            clearSale();
            setMode(e.target.value as typeof mode);
          }}
        >
          <option value="appointment">Randevu adisyonu</option>
          <option value="retail">Mevcut perakende satış</option>
          <option value="new-retail">Yeni perakende satış</option>
        </select>
      </label>
      {mode === "appointment" && (
        <>
          <label>
            Randevu günü
            <input
              type="date"
              disabled={busy || !!draft}
              value={day}
              onChange={(e) => {
                clearSale();
                setAppointments(null);
                setDay(e.target.value);
              }}
            />
          </label>
          {btn("Tamamlanan randevuları yükle", () => loadAppointments())}
          {appointments?.items
            .filter((x) => x.status === "COMPLETED")
            .map((x) => (
              <p key={x.id}>
                {x.customerName ?? "Müşteri"} · {x.serviceName} ·{" "}
                {new Intl.DateTimeFormat("tr-TR", {
                  timeZone: timezone,
                  timeStyle: "short",
                }).format(new Date(x.startsAt))}{" "}
                · {x.price} {x.currency}{" "}
                {btn("Adisyonu aç", () =>
                  selectSale({ businessId, appointmentId: x.id }),
                )}
              </p>
            ))}
          {appointments?.nextCursor &&
            btn("Diğer randevuları yükle", () => loadAppointments(true))}
        </>
      )}
      {mode === "retail" &&
        scope?.retail &&
        scope.expectedCustomerId !== undefined && (
          <>
            <p>Müşteriye bağlı adisyon · {scope.ticketId}</p>
            {!draft &&
              !evidence &&
              btn("Tüm perakende satışlara dön", async () => clearSale())}
          </>
        )}
      {mode === "retail" &&
        !(scope?.retail && scope.expectedCustomerId !== undefined) && (
          <>
            <ProductOrders
              key={JSON.stringify([actorId, businessId])}
              api={api}
              mode="staff"
              run={run}
              busy={busy || !!draft || !!evidence}
              businessId={businessId}
              writable={writable}
              openTicket={(ticketId) =>
                selectSale({ businessId, ticketId, retail: true })
              }
            />
            {btn("Perakende satış geçmişini yükle", () => loadRetail())}
            {retail?.items.map((x) => (
              <p key={x.id}>
                {x.id} ·{" "}
                {new Date(x.createdAt).toLocaleString("tr-TR", {
                  timeZone: timezone,
                })}{" "}
                ·{" "}
                {x.ticket
                  ? x.ticket.lines.length + " satır"
                  : "Diğer para birimi"}{" "}
                {btn("Satışı aç", () =>
                  selectSale({ businessId, ticketId: x.id, retail: true }),
                )}
              </p>
            ))}
            {retail?.nextCursor &&
              btn("Daha eski satışlar", () => loadRetail(true))}
          </>
        )}
      {scope &&
        btn("Seçili adisyonu ve tahsilatı yenile", async () => {
          clearReturn();
          setData(null);
          setDraft(null);
          setMethod("");
          setAmount("");
          setData(await col.readAppointmentCollection(api, scope));
        })}
      {data && (
        <>
          <h4>Seçili adisyon</h4>
          {data.ticket?.discountPercent && (
            <p>
              Adisyon indirimi %{data.ticket.discountPercent} ·{" "}
              {money(data.ticket.discountMinor!)}
            </p>
          )}
          <p>Kalan tahsilat: {money(data.remainingMinor, data.currency)}</p>
          {data.ticket ? (
            data.ticket.lines.map((l) => (
              <p key={l.position}>
                {l.label} · {l.quantity} ×{" "}
                {money(l.unitAmountMinor, data.currency)}
                {l.returnedQuantity
                  ? " · İade edilen " + l.returnedQuantity
                  : ""}
              </p>
            ))
          ) : (
            <p>Henüz adisyon yok.</p>
          )}
          {data.ticket && data.currency === "TRY" && (
            <InvoiceHandoff
              key={JSON.stringify([
                actorId,
                businessId,
                data.ticket.id,
                data.ticket.lines.map((line) => line.returnedQuantity),
              ])}
              api={api}
              businessId={businessId}
              ticketId={data.ticket.id}
              busy={busy}
              run={run}
            />
          )}
          <h4>Son tahsilatlar (iade hariç)</h4>
          {data.items.map((row) => (
            <div key={row.id + ":" + (row.revision ?? 0)}>
              <p>
                {row.method ? methodNames[row.method] : "Yöntem bilinmiyor"} ·{" "}
                {money(row.amountMinor, data.currency)}
              </p>
              {scope && row.method && data.currency === "TRY" && (
                <Correction
                  api={api}
                  scope={scope}
                  row={row}
                  busy={busy}
                  run={run}
                  writable={writable && !draft && !evidence}
                  refresh={async () => {
                    clearReturn();
                    setData(null);
                    setData(await col.readAppointmentCollection(api, scope));
                  }}
                />
              )}
            </div>
          ))}
          {writable &&
            !draft &&
            !evidence &&
            data.currency === "TRY" &&
            BigInt(data.remainingMinor) > 0n && (
              <>
                <label>
                  Ödeme yöntemi
                  <select
                    disabled={busy}
                    value={method}
                    onChange={(e) => setMethod(e.target.value as col.Method)}
                  >
                    <option value="" disabled>
                      Ödeme yöntemi seçin
                    </option>
                    {col.METHODS.map((m) => (
                      <option key={m} value={m}>
                        {methodNames[m]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Tahsil edilen tutar (TL)
                  <input
                    inputMode="decimal"
                    maxLength={20}
                    disabled={busy}
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || !method || !amount.trim()}
                  onClick={() => prepareCollection()}
                >
                  Tahsilatı hazırla
                </button>
                <button
                  type="button"
                  disabled={busy || !method}
                  onClick={() => prepareCollection(true)}
                >
                  Kalan tutarın tamamını hazırla
                </button>
              </>
            )}
        </>
      )}
      {writable &&
        !draft &&
        scope &&
        data?.currency === "TRY" &&
        data.ticket &&
        !evidence &&
        btn("Güncel iade haklarını yükle", loadReturn)}
      {writable &&
        !draft &&
        evidence &&
        scope &&
        data?.ticket?.id === evidence.ticket.id && (
          <article>
            <h4>Ürün / hizmet iadesi</h4>
            <p>
              Gerçekleşmiş para iadesini ilgili asıl tahsilata kaydedin veya
              ödenmemiş bakiyeyi iptal edin. Bankaya veya POS cihazına iade
              talimatı gönderilmez.
            </p>
            <p>Ödenmemiş bakiye: {money(evidence.unpaidMinor)}</p>
            <label>
              İade edilecek satır
              <select
                disabled={busy}
                value={returnPosition ?? ""}
                onChange={(e) => {
                  setReturnPosition(
                    e.target.value ? Number(e.target.value) : null,
                  );
                  setReturnQuantity("1");
                  setRestock(false);
                  setRefundAmounts({});
                }}
              >
                <option value="">Seçin</option>
                {evidence.ticket.lines
                  .filter((l) => l.returnedQuantity < l.quantity)
                  .map((l) => (
                    <option key={l.position} value={l.position}>
                      {l.label} · {money(l.unitAmountMinor)} · İade edilebilir{" "}
                      {l.quantity - l.returnedQuantity} adet
                    </option>
                  ))}
              </select>
            </label>
            {returnPosition !== null && (
              <>
                <label>
                  İade adedi
                  <input
                    inputMode="numeric"
                    maxLength={4}
                    value={returnQuantity}
                    disabled={busy}
                    onChange={(e) => setReturnQuantity(e.target.value)}
                  />
                </label>
                <label>
                  İade nedeni
                  <textarea
                    maxLength={500}
                    value={returnReason}
                    disabled={busy}
                    onChange={(e) => setReturnReason(e.target.value)}
                  />
                </label>
                {evidence.ticket.lines.find(
                  (l) => l.position === returnPosition,
                )?.kind === "PRODUCT" && (
                  <label>
                    <input
                      type="checkbox"
                      checked={restock}
                      disabled={busy}
                      onChange={(e) => setRestock(e.target.checked)}
                    />
                    Yalnızca fiziksel olarak geri alınmış, satılabilir ürünü
                    stoğa ekle
                  </label>
                )}
                <h5>Asıl tahsilatlara dağıtım</h5>
                <p>
                  Boş bırakılan tahsilattan para iadesi kaydedilmez. Kalan tutar
                  yalnızca ödenmemiş bakiyeden düşülebilir.
                </p>
                {evidence.charges
                  .filter((ch) => BigInt(ch.refundableMinor) > 0n)
                  .map((ch) => (
                    <label key={ch.id}>
                      {methodNames[ch.method]} · {ch.id} · İade edilebilir{" "}
                      {money(ch.refundableMinor)}
                      <input
                        inputMode="decimal"
                        maxLength={20}
                        value={refundAmounts[ch.id] ?? ""}
                        disabled={busy}
                        onChange={(e) =>
                          setRefundAmounts((old) => ({
                            ...old,
                            [ch.id]: e.target.value,
                          }))
                        }
                      />
                    </label>
                  ))}
                <button
                  type="button"
                  disabled={busy || !returnReason.trim()}
                  onClick={prepareReturn}
                >
                  İade önizlemesini hazırla
                </button>
              </>
            )}
            <button type="button" disabled={busy} onClick={clearReturn}>
              İade ekranını kapat
            </button>
          </article>
        )}
      {ticketForm && (
        <article>
          <h4>Hizmet ve ürün adisyonu</h4>
          <p>
            Onaylanan ürünler stoktan düşülür. Adisyon tahsilat veya fatura
            değildir.
          </p>
          {mode === "new-retail" && (
            <>
              <p>
                Müşteri:{" "}
                {customer?.label ??
                  (fixedCustomerId === null
                    ? "Anonim satış"
                    : "Müşteri kaydı doğrulanmayı bekliyor")}
              </p>
              {fixedCustomerId === null && (
                <>
                  <label>
                    CRM müşteri arama
                    <input
                      maxLength={100}
                      disabled={busy}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setCustomers(null);
                        setCustomer(null);
                      }}
                    />
                  </label>
                  {btn("Müşteriyi ara", async () => {
                    setCustomers(null);
                    setCustomer(null);
                    setCustomers(
                      await t.searchSaleCustomers(api, businessId, search),
                    );
                  })}
                  {customers?.items.map((x) => (
                    <button
                      type="button"
                      key={x.id}
                      disabled={busy}
                      aria-pressed={customer?.id === x.id}
                      onClick={() => setCustomer(x)}
                    >
                      {x.label}
                    </button>
                  ))}
                  {customers?.nextPage &&
                    btn("Daha fazla müşteri", async () => {
                      const old = customers;
                      const next = await t.searchSaleCustomers(
                        api,
                        businessId,
                        search,
                        old.nextPage!,
                      );
                      setCustomers({
                        items: [
                          ...old.items,
                          ...next.items.filter(
                            (x) => !old.items.some((y) => y.id === x.id),
                          ),
                        ],
                        nextPage: next.nextPage,
                      });
                    })}
                  {customer && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setCustomer(null)}
                    >
                      Anonim satış
                    </button>
                  )}
                </>
              )}
            </>
          )}
          <label>
            Barkod veya ürün kodu
            <input
              value={sku}
              maxLength={64}
              autoComplete="off"
              disabled={busy}
              onChange={(event) => setSku(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !busy && sku.trim()) {
                  event.preventDefault();
                  void run(() => findSku(sku));
                }
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || !sku.trim()}
            onClick={() => void run(() => findSku(sku))}
          >
            Barkodla ürün bul
          </button>
          <ProductBarcodeCapture busy={busy} run={run} onCode={findSku} />
          {btn(
            products
              ? "Seçimleri sıfırla ve ürünleri yenile"
              : "Satılabilir ürünleri yükle",
            () => loadProducts(),
          )}
          {selectedVisit?.requestedProducts?.map((line) => {
            const offer = t.requestedDelivery(line, products?.products ?? []);
            return (
              <p key={line.productId}>
                Talep · {line.name}
                {line.variantLabel ? " · " + line.variantLabel : ""} ×{" "}
                {line.quantity}{" "}
                {offer.quantity ? (
                  <button
                    disabled={busy}
                    type="button"
                    onClick={() =>
                      setCounts((old) => ({
                        ...old,
                        [line.productId]: offer.quantity!,
                      }))
                    }
                  >
                    Teslim edilen {line.quantity} adedi taslağa al
                  </button>
                ) : (
                  offer.notice
                )}
              </p>
            );
          })}
          {products && !products.products.length && !products.nextCursor && (
            <p>Satılabilir ürün yok.</p>
          )}
          {products?.products.map((p) => (
            <div key={p.productId} className="oz-sale-line">
              <span>
                {p.label}
                {p.variantLabel ? " · " + p.variantLabel : ""} ·{" "}
                {money(p.unitAmountMinor)} · Stok {p.stock.toString()}
              </span>
              {stepper(p, -1)}
              <input
                aria-label={p.label + " satış adedi"}
                placeholder="0"
                inputMode="numeric"
                maxLength={4}
                disabled={busy}
                value={counts[p.productId] ?? ""}
                onChange={(e) =>
                  setCounts({ ...counts, [p.productId]: e.target.value })
                }
              />
              {stepper(p, 1)}
            </div>
          ))}
          {products?.nextCursor &&
            btn("Daha fazla ürün", () => loadProducts(true))}
          {products && (
            <label>
              Adisyon indirimi (%)
              <input
                disabled={busy}
                inputMode="numeric"
                placeholder="İsteğe bağlı"
                maxLength={2}
                value={discount}
                onChange={(event) => setDiscount(event.target.value)}
              />
            </label>
          )}
          {subtotal && (
            <output aria-live="polite">
              Ürün ara toplamı · {subtotal.units} adet ·{" "}
              {money(subtotal.amountMinor)}
            </output>
          )}
          {products && (
            <button type="button" disabled={busy} onClick={prepareTicket}>
              Adisyonu hazırla
            </button>
          )}
        </article>
      )}
      <BusinessStaffFinance
        key={staffRevision}
        api={api}
        businessId={businessId}
        timezone={timezone}
        busy={busy}
        run={run}
        writable={writable && !draft && !evidence}
        onPrepare={(command) => {
          if (!writable || draft || evidence) return;
          setDraft({
            requestId: crypto.randomUUID(),
            command: r.parseSalesCommand(command),
          });
          setNotice("");
        }}
      />
      {draft && writable && (
        <article>
          <p>{describe(draft.command)}</p>
          {draft.command.kind === "ticket" &&
            draft.command.products.map((p) => (
              <p key={p.productId}>
                {products?.products.find((x) => x.productId === p.productId)
                  ?.label ?? p.productId}{" "}
                · {p.quantity} ×{" "}
                {money(
                  t.discountedUnit(
                    p.expectedUnitAmountMinor,
                    draft.command.kind === "ticket"
                      ? draft.command.discountPercent
                      : undefined,
                  ),
                )}
              </p>
            ))}
          {draft.command.kind === "return" && (
            <>
              <p>
                İade satırı:{" "}
                {evidence?.ticket.lines.find(
                  (l) =>
                    l.position ===
                    (draft.command.kind === "return"
                      ? draft.command.position
                      : 0),
                )?.label ?? "—"}
              </p>
              {draft.command.allocations.map((part) => (
                <p key={part.originalEntryId}>
                  {evidence?.charges.find(
                    (ch) => ch.id === part.originalEntryId,
                  )?.method ?? "Yöntem doğrulanamadı"}{" "}
                  · {part.originalEntryId} · {money(part.amountMinor)}
                </p>
              ))}
              <p>
                Ödenmemiş iptal: {money(draft.command.waivedMinor)} · Stok geri
                girişi: {draft.command.restock ? "Evet" : "Hayır"}
              </p>
            </>
          )}
          <p>
            {draft.command.kind === "collection"
              ? "Tutarın gerçekten tahsil edildiğini doğrulayın."
              : draft.command.kind === "return"
                ? "Para iadesi gerçekten gerçekleştiyse kaydedin. Ödenmemiş iptal para hareketi değildir. Fiziksel iadeyi tekrarlamayın."
                : draft.command.kind === "staff-payment"
                  ? "Yalnızca gerçekten yapılmış personel ödemesini kaydedin. Bankaya talimat gönderilmez."
                  : draft.command.kind === "ticket"
                    ? "Stoktan düşülecek ürünleri kontrol edin."
                    : "Personel finans kaydı ve geçerli oran kurallarını kontrol edin."}
          </p>
          {btn("Onayla ve kaydet", async () => {
            const d = draft;
            if (window.confirm(describe(d.command) + " · Onaylıyor musunuz?")) {
              if (
                d.command.kind === "ticket" &&
                mode === "new-retail" &&
                fixedCustomerId !== null
              ) {
                if (d.command.businessCustomerId !== fixedCustomerId)
                  throw new Error("Müşteri bağlantısı değişti.");
                await t.readSaleCustomer(api, businessId, fixedCustomerId);
              }
              await mutate(
                () =>
                  r.submitSalesRecovery(
                    api,
                    businessId,
                    actorId,
                    d.requestId,
                    d.command,
                  ),
                "Finansal işlem makbuzu doğrulandı.",
              );
            }
          })}
          <button type="button" disabled={busy} onClick={() => setDraft(null)}>
            Vazgeç
          </button>
        </article>
      )}
    </section>
  );
}

function Correction({
  api,
  scope,
  row,
  busy,
  run,
  writable,
  refresh,
}: {
  api: MvpApiClient;
  scope: col.CollectionScope;
  row: col.PaymentRow;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  writable: boolean;
  refresh: () => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [history, setHistory] = useState<col.CorrectionHistory | null>(null);
  const [editing, setEditing] = useState(false);
  const locked = useRef(false);
  const button = (label: string, action: () => void, disabled = false) => (
    <button type="button" disabled={busy || disabled} onClick={action}>
      {label}
    </button>
  );
  function load() {
    void run(async () => {
      const page = await col.readCorrections(
        api,
        scope,
        row,
        history?.items.at(-1)?.revision,
      );
      setHistory({
        ...page,
        items: [...(history?.items ?? []), ...page.items],
      });
    });
  }
  function save(method: col.Method) {
    if (locked.current || !writable || busy) return;
    locked.current = true;
    void run(async () => {
      try {
        await col.correctTender(api, scope, row, method, reason);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401))
          await refresh();
        throw error;
      }
      await refresh();
    }).finally(() => {
      locked.current = false;
    });
  }
  return (
    <div>
      {row.revision && (!history || history.hasMore)
        ? button(history ? "Daha eski düzeltmeler" : "Düzeltme geçmişi", load)
        : null}
      {history?.items.map((item) => (
        <p key={item.revision}>
          {new Date(item.createdAt).toLocaleString("tr-TR")} · {item.actorId} ·{" "}
          {methodNames[item.priorMethod]} → {methodNames[item.method]} ·{" "}
          {item.reason}
        </p>
      ))}
      {writable &&
        (!editing ? (
          button("Yöntemi düzelt", () => setEditing(true))
        ) : (
          <div>
            <p>
              Yalnızca kayıt yöntemi değişir. Yeni tahsilat veya iade yapılmaz.
              Nakit için ilk işlemin kasası açık olmalı.
            </p>
            <label>
              Düzeltme nedeni
              <input
                disabled={busy}
                value={reason}
                maxLength={300}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {col.METHODS.filter((m) => m !== row.method).map((m) => (
              <div key={m}>
                {button(
                  methodNames[m] + " olarak kaydet",
                  () => save(m),
                  reason.trim().length < 3,
                )}
              </div>
            ))}
            {button("Vazgeç", () => {
              setReason("");
              setEditing(false);
            })}
          </div>
        ))}
    </div>
  );
}
