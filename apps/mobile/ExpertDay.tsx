import { useEffect, useState, useRef } from "react";
import { View, ScrollView, Pressable, useWindowDimensions } from "react-native";
import {
  businessAppointments as appointments,
  businessSchedule,
  type MvpApiClient,
  type MvpBooking,
} from "@beauty-platform/types";
import {
  todayIso,
  AppText as Text,
  useOrzellPalette,
  statusLabels,
} from "./ui";

import { StudioIcon } from "./StudioIcon";
import { ManagerBooking } from "./ManagerBooking";
import type { ManagerBookingStore } from "./manager-booking";
type Page = Awaited<ReturnType<typeof appointments.readAppointmentDay>>;
export function ExpertDay({
  api,
  businessId,
  timezone,
  busy,
  run,
  open,
  day,
  onDayChange,
  canManageSchedule,
  canManageAppointments,
  authScopeKey,
  pendingBookings,
  bookingEntry,
  onBookingEntryHandled,
}: {
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  busy: boolean;
  canManageSchedule: boolean;
  canManageAppointments: boolean;
  authScopeKey: string;
  pendingBookings: ManagerBookingStore;
  bookingEntry?: appointments.BookingCustomerEntry;
  onBookingEntryHandled?: (revision: number) => void;
  day: string;
  onDayChange: (day: string) => void;
  run: (action: () => Promise<void>) => Promise<void>;
  open: (
    item: MvpBooking & {
      endsAt: string;
      updatedAt: string;
      staffId?: string;
      locationId?: string;
      customerName?: string | null;
      staffName?: string | null;
      businessCustomerId?: string | null;
    },
  ) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const { width: viewportWidth } = useWindowDimensions();
  const fitWeek = viewportWidth >= 375;
  const grid = useRef<ScrollView>(null);
  const [loaded, setPage] = useState<(Page & { day: string }) | null>(null);
  const page = loaded?.day === day ? loaded : null;
  const [revision, refresh] = useState(0);
  const [reading, setReading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<appointments.AgendaFilter>("all");
  const [focus, setFocus] = useState<string | null>(null);
  const [compact, setCompact] = useState(true);
  const [roster, setRoster] = useState<
    Awaited<ReturnType<typeof businessSchedule.listScheduleStaff>>
  >([]);
  const [rosterFailed, setRosterFailed] = useState(false);
  useEffect(() => {
    if (!canManageSchedule) return;
    let live = true;
    void Promise.resolve().then(async () => {
      if (!live) return;
      try {
        const list = await businessSchedule.listScheduleStaff(api, businessId);
        if (live) {
          setRoster(list);
          setRosterFailed(false);
        }
      } catch {
        if (live) setRosterFailed(true);
      }
    });
    return () => {
      live = false;
    };
  }, [api, businessId, canManageSchedule]);
  // Read only the chosen business-local date. Ignore a late response after a
  // day, business or session change, including the provisional StrictMode mount.
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(async () => {
      if (!live) return;
      setReading(true);
      setFailed(false);
      setPage(null);
      try {
        const result = await appointments.readAppointmentDay(
          api,
          businessId,
          day,
          timezone,
        );
        if (live) setPage({ ...result, day });
      } catch {
        if (live) setFailed(true);
      } finally {
        if (live) setReading(false);
      }
    });
    return () => {
      live = false;
    };
  }, [api, businessId, day, timezone, revision]);
  const locked = busy || reading;

  const today = todayIso(0, timezone);
  function chooseDay(next: string) {
    if (next === day) return;
    setReading(true);
    setPage(null);
    onDayChange(next);
  }
  const clock = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
  const weekday = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    weekday: "short",
  });
  const displayDay = new Intl.DateTimeFormat("tr-TR", {
    timeZone: "UTC",
    day: "numeric",
    month: "long",
    weekday: "long",
  });
  const columns = appointments.expertColumns(
    page?.items ?? [],
    canManageSchedule ? roster : [],
  );
  const selectedColumn = columns.find((c) => c.id === focus);
  const activeFocus = selectedColumn?.id ?? null;
  const counts = appointments.agendaCounts(
    selectedColumn?.items ?? page?.items ?? [],
  );
  const visible = columns
    .filter((c) => !activeFocus || activeFocus === c.id)
    .map((c) => ({
      ...c,
      items: appointments.filterAgenda(c.items, filter),
    }));
  const rows = appointments.appointmentTimeline(visible, timezone);
  const teamList = compact && visible.length > 1;
  const width = visible.length === 1 ? 230 : 158;
  const scale =
    visible.length === 1
      ? appointments.agendaTimeScale(visible[0]!.items, timezone)
      : null;
  const pxPerMinute = 1.8;
  function openVisit(item: appointments.DayAppointment) {
    onDayChange(day);
    void run(() =>
      open({
        ...item,
        service: { name: item.serviceName },
        staffId: item.expertId,
      }),
    );
  }
  function readMore(prior: Page) {
    void run(async () => {
      const result = await appointments.readAppointmentDay(
        api,
        businessId,
        day,
        timezone,
        prior.nextCursor ?? undefined,
      );
      const seen = new Set(prior.items.map((item) => item.id));
      setPage({
        day,
        items: [
          ...prior.items,
          ...result.items.filter((item) => !seen.has(item.id)),
        ],
        nextCursor: result.nextCursor,
      });
    });
  }
  const weekOptions = Array.from({ length: 7 }, (_, offset) => {
    const date = appointments.shiftAgendaDay(day, offset - 3);
    const active = date === day;
    return (
      <Pressable
        key={date}
        accessibilityLabel={displayDay.format(new Date(date))}
        accessibilityRole="button"
        accessibilityState={{ selected: active }}
        disabled={locked}
        onPress={() => chooseDay(date)}
        style={{
          borderRadius: 14,
          borderWidth: 1,
          borderColor: active ? p.lavender : p.border,
          minWidth: fitWeek ? 0 : 56,
          flex: fitWeek ? 1 : undefined,
          minHeight: 48,
          justifyContent: "center",
          paddingVertical: 6,
          paddingHorizontal: fitWeek ? 1 : 9,
          gap: 3,
          alignItems: "center",
          backgroundColor: active ? p.primary : p.field,
        }}
      >
        <Text
          style={{
            fontSize: fitWeek ? 11 : 12,
            color: active ? "white" : p.muted,
          }}
        >
          {date === today ? "Bugün" : weekday.format(new Date(date))}
        </Text>
        <Text
          style={{
            fontSize: 13,
            fontWeight: "600",
            color: active ? "white" : p.text,
          }}
        >
          {date.slice(8)}.{date.slice(5, 7)}
        </Text>
      </Pressable>
    );
  });
  const compactRoster = columns.length <= 3;
  const expertOptions = page
    ? [{ id: null, name: "Tümü", items: page.items }, ...columns].map((c) => {
        const selected = c.id === activeFocus;
        const count = appointments.filterAgenda(c.items, filter).length;
        return (
          <Pressable
            key={c.id ?? "all"}
            accessibilityRole="button"
            accessibilityLabel={`${c.name} · ${count}${page.nextCursor ? " yüklenen randevu (daha fazlası var)" : " randevu"}`}
            accessibilityState={{ selected, disabled: locked }}
            disabled={locked}
            onPress={() => setFocus(c.id)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              minHeight: 44,
              paddingHorizontal: 9,
              paddingVertical: 5,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: selected ? p.lavender : p.border,
              backgroundColor: selected ? p.raised : p.field,
              ...(compactRoster ? { flexBasis: "47%", flexGrow: 1 } : {}),
            }}
          >
            <StudioIcon name={c.id ? "account" : "customers"} size={15} />
            <Text
              numberOfLines={2}
              style={{ fontSize: 13, ...(compactRoster ? { flex: 1 } : {}) }}
            >
              {c.name}
            </Text>
            <Text
              style={{
                fontSize: 13,
                color: selected ? p.lavender : p.muted,
                fontWeight: "600",
              }}
            >
              {count}
              {page.nextCursor ? "+" : ""}
            </Text>
          </Pressable>
        );
      })
    : [];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="bookings" size={20} />
        <Text style={{ fontWeight: "600", fontSize: 18, flex: 1 }}>
          İşletme ajandası
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Ajandayı yenile"
          disabled={locked}
          onPress={() => refresh((n) => n + 1)}
          style={{
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 8,
          }}
        >
          <Text style={{ color: p.lavender }}>Yenile</Text>
        </Pressable>
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Önceki hafta"
          disabled={locked}
          onPress={() => chooseDay(appointments.shiftAgendaDay(day, -7))}
          style={{
            minWidth: 44,
            minHeight: 44,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: p.raised,
            borderRadius: 14,
          }}
        >
          <Text style={{ color: p.lavender }}>‹</Text>
        </Pressable>
        <Text style={{ flex: 1, textAlign: "center", fontWeight: "600" }}>
          {displayDay.format(new Date(day))}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sonraki hafta"
          disabled={locked}
          onPress={() => chooseDay(appointments.shiftAgendaDay(day, 7))}
          style={{
            minWidth: 44,
            minHeight: 44,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: p.raised,
            borderRadius: 14,
          }}
        >
          <Text style={{ color: p.lavender }}>›</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={locked || day === today}
          onPress={() => chooseDay(today)}
          style={{
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 8,
          }}
        >
          <Text style={{ color: p.lavender }}>Bugün</Text>
        </Pressable>
      </View>
      {fitWeek ? (
        <View style={{ flexDirection: "row", gap: 3 }}>{weekOptions}</View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6 }}
        >
          {weekOptions}
        </ScrollView>
      )}
      {canManageAppointments && (
        <ManagerBooking
          entry={bookingEntry}
          onEntryHandled={onBookingEntryHandled}
          api={api}
          authScopeKey={authScopeKey}
          businessId={businessId}
          timezone={timezone}
          agendaDay={day}
          store={pendingBookings}
          busy={locked}
          run={run}
          onCreated={(createdDay) => {
            setFilter("all");
            setFocus(null);
            if (createdDay === day) refresh((n) => n + 1);
            else chooseDay(createdDay);
          }}
        />
      )}
      {reading && (
        <Text accessibilityLiveRegion="polite">Ajanda yükleniyor…</Text>
      )}
      {failed && (
        <Text accessibilityLiveRegion="polite" style={{ color: p.muted }}>
          Ajanda alınamadı. Yenile ile tekrar deneyin.
        </Text>
      )}
      {page && !reading && (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7 }}
          >
            {appointments.agendaFilters.map(([value, label]) => (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityState={{ selected: filter === value }}
                disabled={locked}
                onPress={() => setFilter(value)}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 12,
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: 14,
                  borderWidth: 1,
                  borderColor: filter === value ? p.lavender : p.border,
                  backgroundColor: filter === value ? p.raised : p.field,
                }}
              >
                <Text style={{ color: filter === value ? p.lavender : p.text }}>
                  {label} · {counts[value]}
                  {page.nextCursor ? "+" : ""}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          {page.nextCursor && (
            <Text style={{ color: p.muted, fontSize: 12 }}>
              Sayılar yüklenen kayıtları gösterir.
            </Text>
          )}
          {rosterFailed && (
            <Text style={{ color: p.muted, fontSize: 12 }}>
              Uzman listesi alınamadı; randevulardaki uzmanlar gösteriliyor.
            </Text>
          )}
          {columns.length > 1 &&
            (compactRoster ? (
              <View
                style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}
                accessibilityLabel="Uzman seçimi"
              >
                {expertOptions}
              </View>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 7 }}
              >
                {expertOptions}
              </ScrollView>
            ))}
          {visible.length > 1 && (
            <View
              style={{
                flexDirection: "row",
                padding: 4,
                borderRadius: 15,
                backgroundColor: p.field,
              }}
            >
              {(["Gün akışı", "Uzman sütunları"] as const).map(
                (title, index) => (
                  <Pressable
                    key={title}
                    accessibilityRole="button"
                    accessibilityState={{ selected: compact === (index === 0) }}
                    disabled={locked}
                    onPress={() => setCompact(index === 0)}
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 12,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor:
                        compact === (index === 0) ? p.raised : p.field,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 14,
                        color: compact === (index === 0) ? p.lavender : p.muted,
                        fontWeight: "600",
                      }}
                    >
                      {title}
                    </Text>
                  </Pressable>
                ),
              )}
            </View>
          )}
          {teamList &&
            rows.map((row) => (
              <View
                key={row.at}
                style={{ flexDirection: "row", marginVertical: 4 }}
              >
                <Text
                  style={{
                    width: 49,
                    fontSize: 13,
                    color: p.lavender,
                    fontWeight: "700",
                    paddingTop: 10,
                  }}
                >
                  {row.label}
                </Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {row.cells.map((cell) =>
                    cell.items.map((item) => (
                      <Pressable
                        accessibilityRole="button"
                        key={item.id}
                        disabled={locked}
                        onPress={() => openVisit(item)}
                        style={{
                          padding: 11,
                          marginBottom: 5,
                          borderRadius: 14,
                          borderWidth: 1,
                          borderLeftWidth: 3,
                          borderColor: p.border,
                          borderLeftColor: p.lavender,
                          backgroundColor: p.surface,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            color: p.lavender,
                            fontWeight: "600",
                          }}
                        >
                          {visible[cell.column]!.name} ·{" "}
                          {clock.format(new Date(item.startsAt))} –{" "}
                          {clock.format(new Date(item.endsAt))}
                        </Text>
                        <Text style={{ fontWeight: "700", marginVertical: 4 }}>
                          {[item.customerName, item.serviceName]
                            .filter(Boolean)
                            .join(" · ")}
                        </Text>
                        <Text style={{ fontSize: 13, color: p.muted }}>
                          {statusLabels[item.status]} ·{" "}
                          {appointments.visitMinutes(item)} dk
                        </Text>
                      </Pressable>
                    )),
                  )}
                </View>
              </View>
            ))}
          {!page.items.length && <Text>Bu gün için randevu yok.</Text>}
          {!!page.items.length && !rows.length && (
            <Text>Seçili filtrede yüklenmiş randevu yok.</Text>
          )}
          {scale && (
            <View style={{ gap: 8 }}>
              <Text style={{ color: p.muted, fontSize: 12 }}>
                Kayıtlı randevular · boş alanlar uygunluk anlamına gelmez
              </Text>
              <View
                style={{
                  height: scale.totalMinutes * pxPerMinute + 22,
                  position: "relative",
                }}
              >
                {scale.ticks.map((tick) => (
                  <View
                    key={tick.minute}
                    style={{
                      position: "absolute",
                      top: tick.minute * pxPerMinute,
                      left: 0,
                      right: 0,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 7,
                    }}
                  >
                    <Text style={{ width: 47, fontSize: 12, color: p.muted }}>
                      {tick.label}
                    </Text>
                    <View
                      style={{
                        flex: 1,
                        borderTopWidth: 1,
                        borderColor: p.border,
                      }}
                    />
                  </View>
                ))}
                {scale.visits.map(({ item, from, duration }) => (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${item.customerName || "Müşteri"} · ${item.serviceName} · ${clock.format(new Date(item.startsAt))} – ${clock.format(new Date(item.endsAt))} · ${statusLabels[item.status]}`}
                    disabled={locked}
                    onPress={() => openVisit(item)}
                    style={{
                      position: "absolute",
                      left: 54,
                      right: 2,
                      top: from * pxPerMinute + 2,
                      height: duration * pxPerMinute - 4,
                      minHeight: 44,
                      backgroundColor: p.raised,
                      borderWidth: 1,
                      borderLeftWidth: 4,
                      borderColor: p.border,
                      borderLeftColor: p.lavender,
                      borderRadius: 11,
                      paddingHorizontal: 9,
                      justifyContent: "center",
                      gap: 2,
                    }}
                  >
                    <Text numberOfLines={1} style={{ fontWeight: "600" }}>
                      {item.customerName || "Müşteri profili"}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 12, color: p.muted }}
                    >
                      {item.serviceName} ·{" "}
                      {clock.format(new Date(item.startsAt))} –{" "}
                      {clock.format(new Date(item.endsAt))}
                    </Text>
                    {duration >= 55 && (
                      <Text
                        numberOfLines={1}
                        style={{ fontSize: 12, color: p.lavender }}
                      >
                        {statusLabels[item.status]}
                      </Text>
                    )}
                  </Pressable>
                ))}
              </View>
            </View>
          )}
          {!teamList && !scale && rows.length > 0 && (
            <ScrollView horizontal ref={grid} key={activeFocus ?? "all"}>
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: "row", paddingLeft: 54, gap: 8 }}>
                  {visible.map((c) => (
                    <View
                      key={c.id}
                      style={{
                        width,
                        padding: 9,
                        backgroundColor: p.raised,
                        borderRadius: 14,
                        gap: 5,
                        alignItems: "center",
                      }}
                    >
                      <StudioIcon name="account" size={20} />
                      <Text style={{ fontWeight: "600", color: p.lavender }}>
                        {c.name}
                      </Text>
                    </View>
                  ))}
                </View>
                {rows.map((row) => (
                  <View
                    key={row.at}
                    style={{
                      flexDirection: "row",
                      borderTopWidth: 1,
                      borderColor: p.border,
                      paddingTop: 7,
                    }}
                  >
                    {row.cells[0]!.column > 0 ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={locked}
                        accessibilityLabel={
                          row.label +
                          " · " +
                          visible[row.cells[0]!.column]!.name +
                          " randevusuna git"
                        }
                        onPress={() =>
                          grid.current?.scrollTo({
                            x: row.cells[0]!.column * (width + 8),
                            animated: true,
                          })
                        }
                        style={{
                          width: 54,
                          minHeight: 44,
                          paddingTop: 8,
                          gap: 4,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: "600",
                            color: p.lavender,
                          }}
                        >
                          {row.label}
                        </Text>
                        <Text
                          style={{ fontSize: 12, color: p.lavender }}
                          numberOfLines={1}
                        >
                          {visible[row.cells[0]!.column]!.name}
                        </Text>
                        <Text style={{ color: p.lavender }}>→</Text>
                      </Pressable>
                    ) : (
                      <Text
                        style={{
                          width: 54,
                          fontSize: 13,
                          fontWeight: "600",
                          color: p.muted,
                          paddingTop: 8,
                        }}
                      >
                        {row.label}
                      </Text>
                    )}
                    {row.cells.map(({ column, items }, index) => (
                      <View
                        key={column}
                        style={{
                          width,
                          gap: 6,
                          marginLeft:
                            (column -
                              (row.cells[index - 1]?.column ?? -1) -
                              1) *
                              (width + 8) +
                            (index ? 8 : 0),
                        }}
                      >
                        {items.map((item) => (
                          <Pressable
                            key={item.id}
                            accessibilityRole="button"
                            disabled={locked}
                            onPress={() => openVisit(item)}
                            style={{
                              padding: 9,
                              backgroundColor: p.field,
                              borderColor: p.border,
                              borderWidth: 1,
                              borderLeftWidth: 3,
                              borderLeftColor: p.lavender,
                              borderRadius: 12,
                              gap: 4,
                            }}
                          >
                            <Text style={{ color: p.lavender }}>
                              {clock.format(new Date(item.startsAt))} –{" "}
                              {clock.format(new Date(item.endsAt))}
                            </Text>
                            <Text style={{ fontWeight: "600" }}>
                              {item.serviceName}
                            </Text>
                            <Text style={{ fontSize: 13, color: p.muted }}>
                              {appointments.visitMinutes(item)} dk ·{" "}
                              {item.staffName ?? "Uzman atanmamış"}
                            </Text>
                            {item.customerName && (
                              <Text>{item.customerName}</Text>
                            )}
                            <View
                              style={{
                                alignSelf: "flex-start",
                                borderRadius: 8,
                                paddingHorizontal: 6,
                                paddingVertical: 3,
                                backgroundColor: p.raised,
                              }}
                            >
                              <Text style={{ color: p.lavender, fontSize: 12 }}>
                                {statusLabels[item.status]}
                              </Text>
                            </View>
                          </Pressable>
                        ))}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            </ScrollView>
          )}
          {page.nextCursor && (
            <Pressable
              accessibilityRole="button"
              style={{ padding: 12 }}
              disabled={locked}
              onPress={() => readMore(page)}
            >
              <Text>Günün devamını yükle</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
