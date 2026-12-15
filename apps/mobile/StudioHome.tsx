import { useEffect, useState } from "react";
import { Image, Pressable, View, StyleSheet, ScrollView } from "react-native";
import {
  customerPanel,
  historicalBookingTarget,
  readPublishedBooking,
  readWorkspaceDay,
  type WorkspaceScope,
  type WorkspaceDay,
  type MvpApiClient,
  type OrzellShareTarget,
  type PublishedShareService,
} from "@beauty-platform/types";
import { AppText as Text, createThemedStyles, formatPrice } from "./ui";
import { StudioTiles, shortcuts } from "./StudioDock";
import { StudioIcon } from "./StudioIcon";
import type { Screen, InsightSection } from "./navigation";
type Base = { api: MvpApiClient; busy: boolean };
type Picked = { target: OrzellShareTarget; service: PublishedShareService };
export function CustomerHome({
  api,
  actor,
  busy,
  onOpen,
  onBook,
}: {
  actor: string;
  onOpen: (s: Screen) => void;
  onBook: (t: OrzellShareTarget) => Promise<boolean>;
} & Base) {
  const s = useStudio();
  const [visits, setVisits] = useState<customerPanel.OwnBooking[]>(),
    [cards, setCards] = useState<Picked[]>([]),
    [error, setError] = useState(false);
  useEffect(() => {
    let live = true;
    void customerPanel
      .readOwnBookings(api, actor)
      .then(async (page) => {
        if (!live) return;
        setVisits(page.items);
        const targets = new Map<string, OrzellShareTarget>();
        for (const x of [...page.items].sort(
          (a, b) => Date.parse(b.startsAt) - Date.parse(a.startsAt),
        )) {
          const target = historicalBookingTarget(x.businessId, x);
          if (!target || x.status !== "COMPLETED") continue;
          const key = target.businessId + "/" + target.serviceId;
          if (!targets.has(key)) targets.set(key, target);
          if (targets.size === 3) break;
        }
        const list = await Promise.all(
          [...targets.values()].map(async (target) => {
            const service = await readPublishedBooking(api, target).catch(
              () => null,
            );
            return service ? { target, service } : null;
          }),
        );
        if (live) setCards(list.filter((x): x is Picked => !!x));
      })
      .catch(() => {
        if (live) setError(true);
      });
    return () => {
      live = false;
    };
  }, [api, actor]);
  const next = visits
    ?.filter(
      (x) =>
        Date.parse(x.startsAt) > Date.now() &&
        ["CONFIRMED", "PENDING"].includes(x.status),
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  return (
    <View style={s.stack}>
      <View style={s.inline}>
        <StudioIcon name="spark" size={17} />
        <Text style={s.kicker}>SANA ÖZEL</Text>
      </View>
      <Text style={s.title}>Bugün sana ne iyi gelir?</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hizmet, işletme veya uzman keşfet"
        disabled={busy}
        onPress={() => onOpen("discover")}
        style={s.explore}
      >
        <Image
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          source={require("./assets/sectors.jpg")}
          accessible={false}
          style={{ width: "100%", height: 106 }}
        />
        <View style={s.search}>
          <StudioIcon name="discover" size={20} />
          <Text style={[s.small, { flex: 1 }]}>
            Hizmet, işletme veya uzman ara
          </Text>
          <Text style={s.action}>›</Text>
        </View>
      </Pressable>
      <StudioTiles
        busy={busy}
        items={[
          ["discover", "Keşfet"],
          ["passport", "Pasaport"],
          ["consultation", "Danışmanlık"],
        ]}
        open={(route) => {
          if (
            route === "discover" ||
            route === "passport" ||
            route === "consultation"
          )
            onOpen(route);
        }}
      />
      {next && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => onOpen("bookings")}
          style={s.hero}
        >
          <Text style={s.eyeline}>
            {next.status === "PENDING" ? "ONAY BEKLİYOR" : "YAKLAŞAN RANDEVUN"}
          </Text>
          <Text style={s.white}>{next.serviceName}</Text>
          <Text style={s.whiteSmall}>{next.businessName}</Text>
          <Text style={s.whiteSmall}>
            {new Date(next.startsAt).toLocaleString("tr-TR", {
              timeZone: next.timezone,
              day: "numeric",
              month: "long",
              weekday: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}{" "}
            →
          </Text>
        </Pressable>
      )}
      {error && (
        <Text style={s.small}>
          Randevular alınamadı. Randevularım bölümünden yeniden deneyebilirsin.
        </Text>
      )}
      {!!cards.length && (
        <>
          <Text style={s.heading}>Yeniden tercih edebilirsin</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.rail}
          >
            {cards.map(({ target, service }) => {
              const expert = service.professionals.find(
                (p) => p.id === target.professionalId,
              );
              return (
                <Pressable
                  accessibilityRole="button"
                  key={target.businessId + "/" + target.serviceId}
                  disabled={busy}
                  onPress={() => void onBook(target)}
                  style={s.service}
                >
                  <View style={s.row}>
                    <StudioIcon name="service" size={32} />
                    <Text style={s.price}>
                      {formatPrice(
                        expert?.price ?? service.service.price,
                        service.service.currency,
                      )}
                    </Text>
                  </View>
                  <Text style={s.heading}>{service.service.name}</Text>
                  <Text style={s.small}>{service.business.name}</Text>
                  <Text style={s.small}>
                    {expert?.displayName ??
                      service.professionals.length + " uzman"}{" "}
                    ·{" "}
                    {expert?.durationMinutes ?? service.service.durationMinutes}{" "}
                    dk
                  </Text>
                  <Text style={s.action}>Saat seç →</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={s.link}
        onPress={() => onOpen("consultation")}
      >
        <StudioIcon name="spark" />
        <View style={{ flex: 1 }}>
          <Text style={s.action}>Görünümünü planla</Text>
          <Text style={s.small}>Ne istediğini birlikte netleştirelim.</Text>
        </View>
      </Pressable>
    </View>
  );
}
export function BusinessHome({
  api,
  b,
  role,
  busy,
  open,
}: Base & {
  b: WorkspaceScope;
  role: string;
  open: (x: { screen: Screen; section?: InsightSection }) => void;
}) {
  const s = useStudio(),
    [data, setData] = useState<WorkspaceDay>(),
    [error, setError] = useState(false),
    [rev, setRev] = useState(0);
  useEffect(() => {
    let live = true;
    void readWorkspaceDay(api, b, role).then(
      (x) => {
        if (live) setData(x);
      },
      () => {
        if (live) setError(true);
      },
    );
    return () => {
      live = false;
    };
  }, [api, b, role, rev]);
  return (
    <View style={s.stack}>
      <Text style={s.kicker}>{data?.date ?? "Gün özeti"}</Text>
      {data?.money && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => open({ screen: "insights", section: "cash" })}
          style={s.hero}
        >
          <View style={s.inline}>
            <StudioIcon name="chart" size={20} color="#e6caff" />
            <Text style={s.eyeline}>GÜNLÜK TAHSİLAT</Text>
          </View>
          {data.money.totals.map((t) => (
            <View key={t.gross} style={{ gap: 4 }}>
              <Text style={s.white}>{t.gross}</Text>
              <Text style={s.whiteSmall}>İade sonrası {t.net}</Text>
            </View>
          ))}
          {!data.money.totals.length && (
            <Text style={s.white}>Tahsilat yok</Text>
          )}
          <View style={s.status}>
            <Text style={s.whiteSmall}>
              Kasa {data.money.open ? "açık" : "kapalı"} →
            </Text>
          </View>
        </Pressable>
      )}
      <View style={s.row}>
        {data && data.capacity !== undefined && (
          <View style={s.cell}>
            <View style={s.inline}>
              <StudioIcon name="chart" size={17} />
              <Text style={s.small}>Doluluk</Text>
            </View>
            <Text style={s.heading}>
              {data.capacity === null ? "Mesai yok" : "%" + data.capacity}
            </Text>
            {data.capacity !== null && (
              <View style={s.track}>
                <View style={[s.fill, { width: `${data.capacity}%` }]} />
              </View>
            )}
          </View>
        )}
        {data?.stock && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            style={s.cell}
            onPress={() => open({ screen: "inventory" })}
          >
            <View style={s.inline}>
              <StudioIcon name="inventory" size={17} />
              <Text style={s.small}>Kritik stok</Text>
            </View>
            <Text style={s.heading}>{data.stock.count} ürün →</Text>
            <Text numberOfLines={1} style={s.small}>
              {data.stock.names}
            </Text>
          </Pressable>
        )}
      </View>
      <StudioTiles
        busy={busy}
        items={shortcuts({
          manage: b.canManageSchedule === true,
          finance: b.canReadFinance === true,
          selected: true,
        })}
        open={(screen, section) => {
          if (screen !== "home" && screen !== "quick")
            open({ screen, ...(section ? { section } : {}) });
        }}
      />
      {data?.calendar && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.card}
          onPress={() => open({ screen: "bookings" })}
        >
          <Text style={s.heading}>Sıradaki randevular →</Text>
          {data.calendar.items.map((x) => (
            <View key={x.id} style={s.agenda}>
              <StudioIcon name="bookings" size={20} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: "600" }}>{x.name}</Text>
                {!!x.staff && <Text style={s.small}>{x.staff}</Text>}
              </View>
              <View style={s.time}>
                <Text style={s.action}>{x.time}</Text>
              </View>
            </View>
          ))}
          {data.calendar.more ? (
            <Text style={s.small}>İlk 50 kayıt · Tümünü gör</Text>
          ) : (
            !data.calendar.items.length && (
              <Text style={s.small}>Bekleyen randevu yok</Text>
            )
          )}
        </Pressable>
      )}
      {b.canReadFinance && data && data.tip !== undefined && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.link}
          onPress={() => open({ screen: "insights", section: "growth" })}
        >
          <StudioIcon name="spark" />
          <View style={{ flex: 1 }}>
            <Text style={s.action}>İşletme asistanı →</Text>
            <Text style={s.small}>
              {data.tip
                ? data.tip.date + " · " + data.tip.text
                : "Bugün hangi konuya odaklanalım?"}
            </Text>
          </View>
        </Pressable>
      )}
      {!data && !error && <Text style={s.small}>Günün hazırlanıyor…</Text>}
      {(error || !!data?.errors.length) && (
        <Pressable
          disabled={busy}
          accessibilityRole="button"
          style={s.card}
          onPress={() => {
            setError(false);
            setData(undefined);
            setRev((x) => x + 1);
          }}
        >
          <Text style={s.action}>
            {data?.errors.join(", ") || "Özet"} alınamadı · Tekrar dene
          </Text>
        </Pressable>
      )}
    </View>
  );
}
export function PassportIntro({
  count,
  more,
}: {
  count: number;
  more: boolean;
}) {
  const s = useStudio();
  return (
    <View style={s.hero}>
      <View style={s.inline}>
        <StudioIcon name="passport" size={22} color="#e6caff" />
        <Text style={s.eyeline}>BEAUTY PASSPORT</Text>
      </View>
      <Text style={s.white}>Bakım yolculuğun</Text>
      <Text style={s.whiteSmall}>
        {count
          ? count +
            (more ? "+" : "") +
            " bakım kaydı · Sonuçlar ve değerlendirmeler"
          : "Hizmetlerin ve bakım sonuçların bir arada."}
      </Text>
    </View>
  );
}
const useStudio = createThemedStyles((p) =>
  StyleSheet.create({
    stack: { gap: 12 },
    explore: {
      borderWidth: 1,
      borderColor: p.border,
      overflow: "hidden",
      backgroundColor: p.surface,
      borderRadius: 20,
    },
    search: {
      flexDirection: "row",
      gap: 10,
      padding: 14,
      alignItems: "center",
    },
    inline: {
      flexDirection: "row",
      gap: 7,
      alignItems: "center",
      flexWrap: "wrap",
    },
    agenda: {
      flexDirection: "row",
      gap: 10,
      alignItems: "center",
      paddingTop: 10,
      borderTopColor: p.border,
      borderTopWidth: 1,
    },
    time: {
      paddingVertical: 6,
      paddingHorizontal: 11,
      backgroundColor: p.raised,
      borderRadius: 14,
    },
    status: {
      alignSelf: "flex-start",
      backgroundColor: "#ffffff14",
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: "#ffffff33",
    },
    row: {
      flexDirection: "row",
      gap: 10,
      alignItems: "center",
      justifyContent: "space-between",
    },
    rail: { gap: 12, paddingRight: 12 },
    card: {
      padding: 17,
      backgroundColor: p.surface,
      borderRadius: 20,
      borderColor: p.border,
      borderWidth: 1,
      gap: 10,
    },
    hero: {
      backgroundColor: p.background === "#06060d" ? "#1c1234" : "#49305e",
      borderRadius: 24,
      padding: 21,
      gap: 7,
      borderWidth: 1,
      borderColor: p.border,
      borderTopWidth: 1,
      borderTopColor: p.lavender,
    },
    kicker: {
      letterSpacing: 2,
      color: p.lavender,
      fontSize: 11,
      fontWeight: "700",
    },
    title: { fontSize: 29, fontWeight: "700", letterSpacing: -1 },
    heading: { fontWeight: "700", fontSize: 18 },
    white: {
      fontWeight: "700",
      fontSize: 28,
      color: "#fff8ed",
      letterSpacing: -0.6,
    },
    whiteSmall: { fontSize: 14, color: "#fff7f1" },
    eyeline: {
      fontSize: 11,
      color: "#ebd7ff",
      flexShrink: 1,
      letterSpacing: 1.8,
      fontWeight: "700",
    },
    link: {
      backgroundColor: p.raised,
      padding: 16,
      borderRadius: 18,
      flexDirection: "row",
      gap: 14,
      alignItems: "center",
    },
    cell: {
      flex: 1,
      padding: 14,
      borderRadius: 18,
      gap: 6,
      backgroundColor: p.surface,
      minHeight: 100,
      borderColor: p.border,
      borderWidth: 1,
    },
    small: { color: p.muted, fontSize: 14, lineHeight: 20 },
    action: { color: p.lavender, fontWeight: "700", fontSize: 15 },
    price: {
      color: p.lavender,
      fontWeight: "700",
      fontSize: 16,
      flexShrink: 1,
    },
    service: {
      padding: 17,
      width: 255,
      borderRadius: 22,
      borderColor: p.border,
      borderWidth: 1,
      backgroundColor: p.surface,
      gap: 6,
    },
    track: {
      marginTop: 7,
      height: 7,
      backgroundColor: p.raised,
      borderRadius: 6,
      overflow: "hidden",
    },
    fill: { height: 7, backgroundColor: p.lavender },
  }),
);
