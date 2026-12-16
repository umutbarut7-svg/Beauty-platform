"use client";
import { useFirstRead } from "./DailyBoard";
import { businessToday } from "./business-contract";
import { AppointmentMaterials } from "./AppointmentMaterials";
import { WhatsappReminder } from "./WhatsappReminder";
import { useRef, useState } from "react";
import { AppointmentResult, type ResultCommand } from "./AppointmentResult";
import { ManagerBooking } from "./ManagerBooking";
import {
  businessAppointments as appointments,
  nextAppointmentStatuses,
  type AppointmentStatus,
  type InventoryUnit,
  type MvpApiClient,
} from "@beauty-platform/types";
type Props = {
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  canManageOperations: boolean;
  canCollect: boolean;
  onRestock: (query: string, unit: InventoryUnit) => void;
  onOpenSale: (appointment: appointments.DayAppointment) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
};
const labels: Record<AppointmentStatus, string> = {
  PENDING: "Bekliyor",
  CONFIRMED: "Onaylandı",
  CHECKED_IN: "Geldi",
  IN_PROGRESS: "Hizmet başladı",
  COMPLETED: "Tamamlandı",
  CANCELLED: "İptal",
  NO_SHOW: "Gelmedi",
};
const local = (v: string, z: string) =>
  new Intl.DateTimeFormat("tr-TR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: z,
  }).format(new Date(v));
export function BusinessAppointments({
  api,
  businessId,
  timezone,
  canManageOperations,
  canCollect,
  onRestock,
  onOpenSale,
  busy: parentBusy,
  run,
}: Props) {
  const initial = useFirstRead(() =>
    canManageOperations ? load() : Promise.resolve(),
  );
  const busy = parentBusy || initial === "reading";
  const pendingResults = useRef(new Map<string, ResultCommand>());
  const [columns, setColumns] = useState(true);
  const [day, setDay] = useState(() => businessToday(timezone));
  const [page, setPage] = useState<Awaited<
    ReturnType<typeof appointments.readAppointmentDay>
  > | null>(null);
  const [history, setHistory] = useState<{
    id: string;
    items: Awaited<ReturnType<typeof appointments.readAppointmentHistory>>;
  } | null>(null);
  const [draft, setDraft] = useState<{
    item: appointments.DayAppointment;
    target: AppointmentStatus;
  } | null>(null);
  const [reason, setReason] = useState(""),
    [message, setMessage] = useState("");
  const [moving, setMoving] = useState<appointments.DayAppointment | null>(
      null,
    ),
    [moveDay, setMoveDay] = useState("");
  const [slots, setSlots] = useState<appointments.RescheduleSlot[] | null>(
      null,
    ),
    [slot, setSlot] = useState<appointments.RescheduleSlot | null>(null),
    [agreed, setAgreed] = useState(false);
  function clearMove() {
    setMoving(null);
    setMoveDay("");
    setSlots(null);
    setSlot(null);
    setAgreed(false);
  }
  const btn = (label: string, action: () => Promise<void>) => (
    <button type="button" disabled={busy} onClick={() => void run(action)}>
      {label}
    </button>
  );
  async function load(more = false, requestedDay = day) {
    if (more && !page?.nextCursor) return;
    const prior = more ? page : null;
    setPage(null);
    setHistory(null);
    setDraft(null);
    setReason("");
    setMessage("");
    clearMove();
    const next = await appointments.readAppointmentDay(
      api,
      businessId,
      requestedDay,
      timezone,
      prior?.nextCursor ?? undefined,
    );
    const seen = new Set(prior?.items.map((v) => v.id) ?? []);
    setPage({
      items: [
        ...(prior?.items ?? []),
        ...next.items.filter((v) => !seen.has(v.id)),
      ],
      nextCursor: next.nextCursor,
    });
  }
  async function confirm() {
    if (!draft) return;
    const current = draft,
      why = reason.trim();
    setDraft(null);
    setPage(null);
    setHistory(null);
    setReason("");
    setMessage(
      "İşlem sonucu doğrulanana kadar yeni durum değişikliği yapmayın.",
    );
    await appointments.changeAppointmentStatus(
      api,
      businessId,
      current.item,
      current.target,
      why,
    );
    const next = await appointments.readAppointmentDay(
      api,
      businessId,
      day,
      timezone,
    );
    setPage(next);
    setMessage("Durum değişikliği kaydedildi; liste yenilendi.");
  }
  const experts = columns && page ? appointments.expertColumns(page.items) : [];
  const rows = columns
    ? appointments.appointmentTimeline(experts, timezone)
    : [];
  return (
    <section aria-label="Randevu yönetimi">
      <h3>Randevu takvimi</h3>
      {initial === "failed" && !page && (
        <p role="alert">
          Takvim alınamadı. Bugünün randevularını yeniden deneyin.
        </p>
      )}
      <p>Saatler işletmenin yerel saatine göre gösterilir ({timezone}).</p>
      <label>
        Randevu günü
        <input
          type="date"
          value={day}
          disabled={busy}
          onChange={(e) => {
            setDay(e.target.value);
            setPage(null);
            setHistory(null);
            setDraft(null);
            setReason("");
            setMessage("");
            clearMove();
          }}
        />
      </label>
      {btn("Bugünün randevuları", async () => {
        const today = businessToday(timezone);
        setDay(today);
        await load(false, today);
      })}
      {day &&
        day !== businessToday(timezone) &&
        btn("Seçili günü göster", () => load())}
      {message && <p role="status">{message}</p>}
      {canManageOperations && (
        <ManagerBooking
          api={api}
          businessId={businessId}
          timezone={timezone}
          busy={busy}
          run={run}
          onCreated={async (newDay) => {
            clearMove();
            setDraft(null);
            setHistory(null);
            setDay(newDay);
            setPage(null);
            setPage(
              await appointments.readAppointmentDay(
                api,
                businessId,
                newDay,
                timezone,
              ),
            );
          }}
        />
      )}
      {page && (
        <>
          {!page.items.length && <p>Bu gün için randevu bulunamadı.</p>}
          {page.items.length > 0 && (
            <button
              type="button"
              disabled={busy || !!draft || !!moving}
              aria-pressed={columns}
              onClick={() => setColumns(!columns)}
            >
              {columns ? "Zaman sırasına geç" : "Uzman sütunlarına geç"}
            </button>
          )}
          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                columns && experts.length
                  ? "4rem repeat(" + experts.length + ", minmax(15rem,1fr))"
                  : "minmax(0,1fr)",
              gap: 10,
              overflowX: "auto",
              paddingBlock: 12,
              alignItems: "start",
              overflowWrap: "anywhere",
            }}
          >
            {experts.map((expert, i) => (
              <h3
                key={expert.id}
                style={{
                  gridColumn: i + 2,
                  gridRow: 1,
                  margin: 0,
                  background: "var(--raised)",
                  color: "var(--accent)",
                  borderRadius: 14,
                  padding: 14,
                }}
              >
                {expert.name} · {expert.items.length}
              </h3>
            ))}
            {rows.map((row, i) => (
              <time
                key={row.at}
                dateTime={new Date(row.at).toISOString()}
                style={{
                  gridColumn: 1,
                  gridRow: i + 2,
                  paddingTop: 14,
                  fontWeight: 600,
                  position: "sticky",
                  left: 0,
                  background: "var(--background)",
                }}
              >
                {row.label}
              </time>
            ))}
            {(columns
              ? rows.flatMap((row, i) =>
                  row.cells.map((cell) => ({
                    key: row.at + ":" + cell.column,
                    style: { gridColumn: cell.column + 2, gridRow: i + 2 },
                    items: cell.items,
                  })),
                )
              : [{ key: "list", style: {}, items: page.items }]
            ).map((cell) => (
              <div key={cell.key} style={cell.style}>
                {cell.items.map((item) => (
                  <article key={item.id}>
                    <h4>
                      {item.serviceName} · {labels[item.status]}
                    </h4>
                    <p>
                      {local(item.startsAt, timezone)} –{" "}
                      {local(item.endsAt, timezone)} ·{" "}
                      {appointments.visitMinutes(item)} dk
                    </p>
                    <p>
                      {item.customerName || "Müşteri profili"} ·{" "}
                      {item.staffName ?? "Uzman belirtilmedi"} ·{" "}
                      {item.locationName ?? "Konum belirtilmedi"}
                    </p>
                    <p>
                      Randevu bedeli: {item.price} {item.currency}
                    </p>
                    {item.requestedProducts?.map((p) => (
                      <p key={p.productId}>
                        Ürün talebi · {p.name} × {p.quantity} · Birim {p.price}{" "}
                        {p.currency} · Yalnız teslimde adisyona ekle
                      </p>
                    ))}
                    {canManageOperations &&
                      item.status === "CONFIRMED" &&
                      Date.parse(item.startsAt) > Date.now() &&
                      Date.parse(item.startsAt) <= Date.now() + 86_400_000 && (
                        <WhatsappReminder
                          key={item.id}
                          api={api}
                          businessId={businessId}
                          appointmentId={item.id}
                          busy={busy}
                          run={run}
                        />
                      )}
                    {canManageOperations && item.status === "COMPLETED" && (
                      <AppointmentResult
                        api={api}
                        businessId={businessId}
                        appointmentId={item.id}
                        pending={pendingResults.current}
                        busy={busy}
                        run={run}
                      />
                    )}
                    {canManageOperations && item.status === "COMPLETED" && (
                      <>
                        {canCollect && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onOpenSale(item)}
                          >
                            Adisyon ve tahsilatı aç
                          </button>
                        )}
                        <AppointmentMaterials
                          onRestock={onRestock}
                          api={api}
                          businessId={businessId}
                          appointmentId={item.id}
                          busy={busy}
                          run={run}
                        />
                      </>
                    )}
                    {btn("Durum geçmişi", async () => {
                      setHistory(null);
                      setHistory({
                        id: item.id,
                        items: await appointments.readAppointmentHistory(
                          api,
                          businessId,
                          item.id,
                        ),
                      });
                    })}
                    {history?.id === item.id && (
                      <>
                        {!history.items.length && <p>Geçmiş kaydı yok.</p>}
                        {history.items.map((h) => (
                          <p key={h.id}>
                            {h.fromStatus ? labels[h.fromStatus] + " → " : ""}
                            {labels[h.toStatus]} ·{" "}
                            {local(h.changedAt, timezone)}
                            {h.reason ? " · " + h.reason : ""}
                          </p>
                        ))}
                      </>
                    )}
                    {canManageOperations &&
                      !draft &&
                      !moving &&
                      (item.status === "PENDING" ||
                        item.status === "CONFIRMED") && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            clearMove();
                            setMoving(item);
                            setMoveDay(day);
                          }}
                        >
                          Randevuyu yeniden planla
                        </button>
                      )}
                    {canManageOperations &&
                      !draft &&
                      !moving &&
                      nextAppointmentStatuses(item.status).map((target) => (
                        <button
                          key={target}
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setDraft({ item, target });
                            setReason("");
                          }}
                        >
                          {labels[target]} olarak işaretle
                        </button>
                      ))}
                  </article>
                ))}
              </div>
            ))}
          </div>
          {page.nextCursor &&
            !draft &&
            !moving &&
            btn("Diğer randevuları yükle", () => load(true))}
        </>
      )}
      {moving && (
        <article>
          <h4>Randevuyu yeniden planla</h4>
          <p>
            {moving.customerName ?? "Müşteri"} · {moving.serviceName} ·{" "}
            {moving.staffName ?? "Uzman"} · Mevcut:{" "}
            {local(moving.startsAt, timezone)}
          </p>
          <p>
            Hizmet, uzman, süre ve fiyat korunur. Yeni saat müşteriyle mutabık
            kalınmalıdır. Bu işlem otomatik bildirim göndermez. Bekleyen
            bildirim veya adisyon varsa işlem reddedilir.
          </p>
          <label>
            Yeni gün
            <input
              type="date"
              disabled={busy}
              value={moveDay}
              onChange={(e) => {
                setMoveDay(e.target.value);
                setSlots(null);
                setSlot(null);
                setAgreed(false);
              }}
            />
          </label>
          {btn("Uygun saatleri göster", async () => {
            setSlots(null);
            setSlot(null);
            setAgreed(false);
            setSlots(
              await appointments.readRescheduleSlots(
                api,
                businessId,
                moving,
                moveDay,
                timezone,
              ),
            );
          })}
          {slots && (
            <>
              {!slots.length && <p>Uygun saat bulunamadı.</p>}
              {slots.map((s) => (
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
                  {local(s.startsAt, timezone)} – {local(s.endsAt, timezone)}
                </button>
              ))}
            </>
          )}
          {slot && (
            <>
              <label>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                />
                Müşterinin yeni saati kabul ettiğini doğruluyorum.
              </label>
              <button
                type="button"
                disabled={busy || !agreed}
                onClick={() =>
                  void run(async () => {
                    const item = moving,
                      chosen = slot,
                      newDay = moveDay;
                    if (
                      !window.confirm(
                        local(item.startsAt, timezone) +
                          " → " +
                          local(chosen.startsAt, timezone) +
                          " olarak değiştirilsin mi?",
                      )
                    )
                      return;
                    clearMove();
                    setPage(null);
                    setHistory(null);
                    setMessage(
                      "İşlem sonucu doğrulanana kadar eski ve yeni günün kayıtlarını kontrol edin.",
                    );
                    await appointments.confirmReschedule(
                      api,
                      businessId,
                      item,
                      chosen,
                      agreed,
                    );
                    setDay(newDay);
                    setPage(
                      await appointments.readAppointmentDay(
                        api,
                        businessId,
                        newDay,
                        timezone,
                      ),
                    );
                    setMessage("Randevu yeniden planlandı.");
                  })
                }
              >
                Yeni saati onayla
              </button>
            </>
          )}
          <button type="button" disabled={busy} onClick={clearMove}>
            Vazgeç
          </button>
        </article>
      )}
      {draft && (
        <article>
          <h4>Durum değişikliğini onayla</h4>
          <p>
            {draft.item.serviceName} · {local(draft.item.startsAt, timezone)} ·{" "}
            {labels[draft.item.status]} → {labels[draft.target]}
          </p>
          <label>
            İşlem açıklaması
            <textarea
              maxLength={500}
              disabled={busy}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <p>
            Randevu durumu değişecektir. Tahsilat veya iade kaydı oluşturulmaz.
            Kayıt değişmişse işlem reddedilir.
          </p>
          <button
            type="button"
            disabled={
              busy ||
              ((draft.target === "CANCELLED" || draft.target === "NO_SHOW") &&
                !reason.trim())
            }
            onClick={() => void run(confirm)}
          >
            Durumu onayla
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDraft(null);
              setReason("");
            }}
          >
            Vazgeç
          </button>
        </article>
      )}
    </section>
  );
}
