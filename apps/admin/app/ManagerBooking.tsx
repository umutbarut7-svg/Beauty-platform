"use client";
import { useEffect, useRef, useState } from "react";
import { businessToday } from "./business-contract";
import {
  businessAppointments as a,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  entry?: a.BookingCustomerEntry;
  onEntryHandled?: (revision: number) => void;
  businessId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onCreated: (day: string) => Promise<void>;
};
const time = (v: string, z: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: z,
  }).format(new Date(v));
export function ManagerBooking({
  api,
  entry,
  onEntryHandled,
  businessId,
  timezone,
  busy,
  run,
  onCreated,
}: Props) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [customers, setCustomers] = useState<Awaited<
      ReturnType<typeof a.readBookingCustomers>
    > | null>(null);
  const [customer, setCustomer] = useState(""),
    [options, setOptions] = useState<a.BookingOption[]>([]),
    [choice, setChoice] = useState(""),
    [location, setLocation] = useState(""),
    [day, setDay] = useState("");
  const [quote, setQuote] = useState<a.BookingQuote | null>(null),
    [slot, setSlot] = useState<a.RescheduleSlot | null>(null),
    [agreed, setAgreed] = useState(false);
  const [pending, setPending] = useState<{
      command: a.BookingCommand;
      day: string;
    } | null>(null),
    [notice, setNotice] = useState("");
  const selectedCustomer = customers?.items.find((c) => c.id === customer);
  const option = options.find((o) => o.staffId + ":" + o.serviceId === choice);
  function resetQuote() {
    setQuote(null);
    setSlot(null);
    setAgreed(false);
  }
  const appliedEntry = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (
      !entry ||
      entry.businessId !== businessId ||
      busy ||
      appliedEntry.current === entry.revision
    )
      return;
    appliedEntry.current = entry.revision;
    onEntryHandled?.(entry.revision);
    if (pending || open) {
      setNotice(
        "Önce açık randevu taslağını tamamlayın veya kapatın. Sonra müşteri kartından tekrar açın.",
      );
      return;
    }
    const id = entry.customerId;
    void run(async () => {
      setNotice("");
      const page = await a.readBookingCustomer(api, businessId, id);
      const catalogue = await a.readBookingOptions(api, businessId);
      setCustomers(page);
      setCustomer(id);
      setOptions(catalogue);
      setChoice("");
      setLocation("");
      setSearch("");
      setDay(businessToday(timezone));
      resetQuote();
      setOpen(true);
    });
  }, [entry, businessId, busy]);
  async function submit(command: a.BookingCommand, newDay: string) {
    setPending({ command, day: newDay });
    resetQuote();
    setNotice("Kayıt sonucu belirsizse aynı işlem kimliğiyle kontrol edin.");
    const result = await a.postBooking(api, businessId, command);
    setPending(null);
    setNotice("Randevu oluşturuldu: " + result.id);
    setOpen(false);
    await onCreated(newDay);
  }
  return (
    <article aria-label="Yeni randevu">
      {notice && <p role="status">{notice}</p>}
      {pending ? (
        <>
          <p>
            Bekleyen randevu: {time(pending.command.startsAt, timezone)}. Yeni
            kayıt oluşturmadan önce mevcut işlemi doğrulayın.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => submit(pending.command, pending.day))}
          >
            Aynı işlemle sonucu doğrula
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  "Randevu kaydedilmiş olabilir. Takvimi kontrol edeceğinizi onaylıyor musunuz?",
                )
              ) {
                setPending(null);
                setNotice("Yeni randevudan önce takvimi kontrol edin.");
              }
            }}
          >
            Beklemeyi kapat
          </button>
        </>
      ) : !open ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setOpen(true);
            setNotice("");
          }}
        >
          Yeni randevu oluştur
        </button>
      ) : (
        <>
          <h4>Yeni işletme randevusu</h4>
          <p>
            Aktif CRM müşterileri. Hesapsız müşteri seçeneği yalnızca izinli
            pilot işletmede görünür. Randevu bekliyor durumunda açılır; otomatik
            mesaj, kullanıcı hesabı veya tahsilat oluşturulmaz.
          </p>
          <label>
            Müşteri adı, telefon veya e-posta
            <input
              maxLength={100}
              disabled={busy}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setCustomers(null);
                setCustomer("");
                resetQuote();
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || search.trim().length < 2}
            onClick={() =>
              void run(async () => {
                setCustomers(null);
                setCustomer("");
                resetQuote();
                setCustomers(
                  await a.readBookingCustomers(api, businessId, search),
                );
              })
            }
          >
            Müşteriyi ara
          </button>
          {customers && (
            <>
              <label>
                Müşteri
                <select
                  disabled={busy}
                  value={customer}
                  onChange={(e) => {
                    setCustomer(e.target.value);
                    resetQuote();
                  }}
                >
                  <option value="">Seçin</option>
                  {customers.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ·{" "}
                      {c.accountKind === "CRM_ONLY"
                        ? "Hesapsız CRM"
                        : "Hesaplı"}
                    </option>
                  ))}
                </select>
              </label>
              {customers.limited && <p>Daha kesin arama yapın.</p>}
            </>
          )}
          <button
            type="button"
            disabled={busy || !customer}
            onClick={() =>
              void run(async () => {
                setOptions([]);
                setChoice("");
                setLocation("");
                resetQuote();
                setOptions(await a.readBookingOptions(api, businessId));
              })
            }
          >
            Hizmet ve uzman seçeneklerini yükle
          </button>
          {!!options.length && (
            <label>
              Hizmet ve uzman
              <select
                disabled={busy}
                value={choice}
                onChange={(e) => {
                  setChoice(e.target.value);
                  setLocation("");
                  resetQuote();
                }}
              >
                <option value="">Seçin</option>
                {options.map((o) => (
                  <option
                    key={o.staffId + ":" + o.serviceId}
                    value={o.staffId + ":" + o.serviceId}
                  >
                    {o.serviceName} · {o.staffName}
                  </option>
                ))}
              </select>
            </label>
          )}
          {option && (
            <label>
              Konum
              <select
                disabled={busy}
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                  resetQuote();
                }}
              >
                <option value="">Seçin</option>
                {option.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Gün
            <input
              type="date"
              disabled={busy}
              value={day}
              onChange={(e) => {
                setDay(e.target.value);
                resetQuote();
              }}
            />
          </label>
          <button
            type="button"
            disabled={busy || !customer || !option || !location || !day}
            onClick={() =>
              void run(async () => {
                if (!option || !selectedCustomer) return;
                resetQuote();
                setQuote(
                  await a.readBookingQuote(
                    api,
                    businessId,
                    {
                      accountKind: selectedCustomer.accountKind,
                      businessCustomerId: customer,
                      staffMemberId: option.staffId,
                      serviceId: option.serviceId,
                      locationId: location,
                      date: day,
                    },
                    timezone,
                  ),
                );
              })
            }
          >
            Uygun saatleri ve fiyatı göster
          </button>
          {quote && (
            <>
              <p>
                Randevu bedeli: {quote.price} {quote.currency}
              </p>
              {quote.slots.length ? (
                <p role="status">
                  {quote.slots.length} uygun başlangıç saati · İlk seçenek{" "}
                  {time(quote.slots[0]!.startsAt, timezone)}
                </p>
              ) : (
                <p>Uygun saat yok.</p>
              )}
              {quote.slots.map((s) => (
                <button
                  type="button"
                  key={s.startsAt}
                  disabled={busy}
                  aria-pressed={slot?.startsAt === s.startsAt}
                  onClick={() => {
                    setSlot(s);
                    setAgreed(false);
                  }}
                >
                  {time(s.startsAt, timezone)} – {time(s.endsAt, timezone)}
                </button>
              ))}
            </>
          )}
          {quote && slot && (
            <>
              {quote.accountKind === "CRM_ONLY" && (
                <p>
                  Bu kayıt yalnızca işletmenin CRM müşterisine bağlanır;
                  müşteriye ORZELL hesabı açılmaz.
                </p>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={agreed}
                  disabled={busy}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                Müşterinin bu hizmet, saat ve fiyatı kabul ettiğini
                doğruluyorum.
              </label>
              <button
                type="button"
                disabled={busy || !agreed}
                onClick={() =>
                  void run(async () => {
                    const command = a.prepareBooking(
                      quote,
                      slot,
                      crypto.randomUUID(),
                      agreed,
                    );
                    if (
                      window.confirm(
                        "Randevu " +
                          time(slot.startsAt, timezone) +
                          " · " +
                          quote.price +
                          " " +
                          quote.currency +
                          " olarak oluşturulsun mu?",
                      )
                    )
                      await submit(command, quote.date);
                  })
                }
              >
                Randevuyu oluştur
              </button>
            </>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              resetQuote();
            }}
          >
            Vazgeç
          </button>
        </>
      )}
    </article>
  );
}
