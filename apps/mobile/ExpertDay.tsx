import { useState } from "react";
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
  const [page, setPage] = useState<(Page & { day: string }) | null>(null);
  const clock = new Intl.DateTimeFormat("tr-TR", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
  function read(day: string, prior?: Page) {
    void run(async () => {
      if (!prior) setPage(null);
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
      <Text style={{ fontWeight: "600", fontSize: 18 }}>Uzman takvimi</Text>
      <ScrollView horizontal contentContainerStyle={{ gap: 8 }}>
        {Array.from({ length: 14 }, (_, offset) => {
          const day = todayIso(offset, timezone);
          const active = day === page?.day;
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              disabled={busy}
              onPress={() => read(day)}
              style={{
                borderRadius: 14,
                padding: 14,
                backgroundColor: active ? p.primary : p.raised,
              }}
            >
              <Text style={{ color: active ? "white" : p.text }}>
                {offset === 0
                  ? "Bugün"
                  : offset === 1
                    ? "Yarın"
                    : day.split("-").reverse().slice(0, 2).join(".")}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {page && (
        <>
          {!page.items.length && <Text>Bu gün için randevu yok.</Text>}
          <ScrollView horizontal contentContainerStyle={{ gap: 10 }}>
            {appointments.expertColumns(page.items).map((col) => (
              <View key={col.id} style={{ width: 175, gap: 8 }}>
                <Text style={{ fontWeight: "600", color: p.lavender }}>
                  {col.name}
                </Text>
                {col.items.map((item) => (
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
                      padding: 12,
                      backgroundColor: p.surface,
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
                    <Text>{item.serviceName}</Text>
                    {item.customerName && <Text>{item.customerName}</Text>}
                    <Text style={{ color: p.muted }}>
                      {statusLabels[item.status]}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </ScrollView>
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
