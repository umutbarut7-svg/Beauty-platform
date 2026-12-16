import { useState, useRef } from "react";
import { View, ScrollView, Pressable } from "react-native";
import {
  businessAppointments as appointments,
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
type Page = Awaited<ReturnType<typeof appointments.readAppointmentDay>>;
export function ExpertDay({
  api,
  businessId,
  timezone,
  busy,
  run,
  open,
}: {
  api: MvpApiClient;
  businessId: string;
  timezone: string;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  open: (
    item: MvpBooking & {
      endsAt: string;
      updatedAt: string;
      staffId?: string;
      locationId?: string;
    },
  ) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const grid = useRef<ScrollView>(null);
  const [page, setPage] = useState<(Page & { day: string }) | null>(null);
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
  const columns = appointments.expertColumns(page?.items ?? []);
  const [focus, setFocus] = useState<string | null>(null);
  const visible = columns.filter((c) => !focus || focus === c.id);
  const rows = appointments.appointmentTimeline(visible, timezone);
  const width = visible.length === 1 ? 200 : 158;
  function read(day: string, prior?: Page) {
    void run(async () => {
      if (!prior) {
        setPage(null);
        setFocus(null);
      }
      const result = await appointments.readAppointmentDay(
        api,
        businessId,
        day,
        timezone,
        prior?.nextCursor ?? undefined,
      );
      const seen = new Set(prior?.items.map((item) => item.id));
      setPage({
        day,
        items: [
          ...(prior?.items ?? []),
          ...result.items.filter((item) => !seen.has(item.id)),
        ],
        nextCursor: result.nextCursor,
      });
    });
  }
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="bookings" size={20} />
        <Text style={{ fontWeight: "600", fontSize: 18 }}>Uzman takvimi</Text>
      </View>
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {Array.from({ length: 14 }, (_, offset) => {
          const day = todayIso(offset, timezone);
          const active = day === page?.day;
          return (
            <Pressable
              key={day}
              accessibilityLabel={displayDay.format(new Date(day))}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              disabled={busy}
              onPress={() => read(day)}
              style={{
                borderRadius: 14,
                borderWidth: 1,
                borderColor: active ? p.lavender : p.border,
                minWidth: 56,
                padding: 9,
                gap: 5,
                alignItems: "center",
                backgroundColor: active ? p.primary : p.field,
              }}
            >
              <Text style={{ fontSize: 12, color: active ? "white" : p.muted }}>
                {offset === 0
                  ? "Bugün"
                  : offset === 1
                    ? "Yarın"
                    : weekday.format(new Date(day))}
              </Text>
              <Text
                style={{ fontWeight: "600", color: active ? "white" : p.text }}
              >
                {day.slice(8)}.{day.slice(5, 7)}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {page && (
        <>
          <Text style={{ fontWeight: "600" }}>
            {displayDay.format(new Date(page.day))} · {page.items.length}
            {page.nextCursor ? "+" : ""} kayıt
          </Text>
          {columns.length > 1 && (
            <ScrollView horizontal contentContainerStyle={{ gap: 7 }}>
              {[{ id: null, name: "Tümü" }, ...columns].map((c) => (
                <Pressable
                  key={c.id ?? "all"}
                  accessibilityRole="button"
                  accessibilityState={{ selected: c.id === focus }}
                  disabled={busy}
                  onPress={() => setFocus(c.id)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 7,
                    minHeight: 44,
                    paddingHorizontal: 12,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: c.id === focus ? p.lavender : p.border,
                    backgroundColor: c.id === focus ? p.raised : p.field,
                  }}
                >
                  <StudioIcon name={c.id ? "account" : "customers"} size={16} />
                  <Text>{c.name}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!page.items.length && <Text>Bu gün için randevu yok.</Text>}
          {rows.length > 0 && (
            <ScrollView horizontal ref={grid} key={focus ?? "all"}>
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
                        disabled={busy}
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
                            disabled={busy}
                            onPress={() => {
                              setPage(null);
                              void run(() =>
                                open({
                                  ...item,
                                  service: { name: item.serviceName },
                                  staffId: item.expertId,
                                }),
                              );
                            }}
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
                            <Text style={{ color: p.muted }}>
                              {statusLabels[item.status]}
                            </Text>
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
              disabled={busy}
              onPress={() => read(page.day, page)}
            >
              <Text>Günün devamını yükle</Text>
            </Pressable>
          )}
        </>
      )}
      <Text style={{ fontWeight: "600", fontSize: 18 }}>Randevu listesi</Text>
    </View>
  );
}
