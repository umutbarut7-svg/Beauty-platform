import { TenderRing, tenderColor } from "./TenderRing";
import { LocalVenues, type AreaProps } from "./LocalVenues";
import { useEffect, useState } from "react";
import { Image, Pressable, View, StyleSheet, ScrollView } from "react-native";
import {
  customerPanel,
  historicalBookingTarget,
  readPublishedBooking,
  readWorkspaceDay,
  storefront,
  passportVisitDate,
  passportUsedProducts,
  type PassportEntry,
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
// Local alpha ramp works in native and web renderers without remote images.
function Glow() {
  return (
    <Image
      accessible={false}
      resizeMode="stretch"
      source={{
        uri: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAFAAAAAoCAYAAABpYH0BAAACtUlEQVR42t2aYW7kMAiFwTuH2/PuAWH/tFKGAn7YaWzPSFadZDRJvj7wg4T//VX6pQ87o13+2vHHmaP7snE9r52TmZOZq5mrmUuj5z8M7vOO802/c9v2CoC//Y/hItSpzycBVCfsvO3jASq4rwdn5ndu224bKihTEwIxSvp2v3YWC+j4awEkHoSonbkd7MzvSA9v47UImnfDmXKq8DyIdlGx+7LtUJmvh+CpuXBOQm4UHiX7r8fF8X6a+L/lCswuEoWADLksjBnAY0I4Cl0uqnBmyBdQuVQhWZT0KhFapUAvhGfBMKhGuYCToMTUIDdutYioSdBchORtZ/7WQmSjQnVqYjSEv+fyejjv2YsZgUhF9ZGBJ0EjYQTgoyHs2QgUIhXUx0F9jMy3BehdDBcXDCmUpxIA1CAHZo2H1B08baTVMaoRQEkUJp3zNXOeFoDrtcm2WYUpWel+NCkDP2etSQSZDcgI4nE50CuPrBLFgOuFLRfUp6ACS2Z6RQ5EmgdWhQIAVGNRLLgGqI+BVtqbCleEsHZgeiHaHIhqKgsbuhacdkK4sogsW4UziGIUJIEhztTnwVNwAUFzIK0O4axssiqUwJZEimtg3jsaYKZGW7d6lYNnkiMFZrnvaICaFPFe8W/VGKltJPfNAKSdFMgGIjsgvZuP/F7PtqDPmjPPSjvYmAhiBtIr0dC8lymvApBoAx+I2Juoj0dBT691vvdxAL2ciLTge81RHsh9xwLMlIiEJAPQEPOMAlzazqq0ujLQKLQZ9XVVuBvAXkh7T/aqqqvCSyHuCpCo/9oGF3zeLLwQ4s4AkVU6emCfQRt5DS580H4CQCQ3eiGPgOPJyDgGIAIygqgTyusq8TSAo4qMUsHIW1tv3z8VoHczGUy6Cd6P854OsAozAjvsDD4JYHajiDEfslX/Ab91OG4QDfH0AAAAAElFTkSuQmCC",
      }}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
      }}
    />
  );
}
type Base = { api: MvpApiClient; busy: boolean };
type Picked = { target: OrzellShareTarget; service: PublishedShareService };
export function CustomerHome({
  api,
  actor,
  busy,
  onOpen,
  onBook,
  onSector,
  onMap,
  area,
}: {
  area?: AreaProps;
  actor: string;
  onSector?: (sector: number) => void;
  onMap: () => void;
  onOpen: (s: Screen) => void;
  onBook: (t: OrzellShareTarget) => Promise<boolean>;
} & Base) {
  const s = useStudio();
  const [visits, setVisits] = useState<customerPanel.OwnBooking[]>(),
    [cards, setCards] = useState<Picked[]>([]),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [heroPhoto, setHeroPhoto] = useState({ width: 130, height: 142 });
  useEffect(() => {
    let live = true;
    setVisits(undefined);
    setCards([]);
    setError(false);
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
  }, [api, actor, retry]);
  const next = visits
    ?.filter(
      (x) =>
        Date.parse(x.startsAt) > Date.now() &&
        ["CONFIRMED", "PENDING"].includes(x.status),
    )
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))[0];
  return (
    <View style={s.stack}>
      <View style={{ gap: 4 }}>
        <Text accessibilityRole="header" style={s.title}>
          Merhaba
        </Text>
        <Text style={s.small}>Bugün sana ne iyi gelir?</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hizmet, işletme veya uzman keşfet"
        disabled={busy}
        onPress={() => onOpen("discover")}
        style={s.explore}
      >
        <View style={s.search}>
          <StudioIcon name="discover" size={20} />
          <Text style={[s.small, { flex: 1 }]}>
            Hizmet, işletme veya uzman ara
          </Text>
          <Text style={s.action}>›</Text>
        </View>
      </Pressable>
      <View style={s.row}>
        {["Güzellik", "Spor", "Sağlık"].map((label, i) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label + " kategorisini aç"}
            disabled={busy}
            onPress={() => (onSector ? onSector(i) : onOpen("discover"))}
            style={({ pressed }) => [s.sector, pressed && { opacity: 0.75 }]}
          >
            <View
              style={{ width: "100%", paddingTop: "69%", overflow: "hidden" }}
            >
              <Image
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                source={require("./assets/sectors.jpg")}
                accessible={false}
                style={{
                  position: "absolute",
                  // The source is a three-square contact sheet. Keep the
                  // original aspect ratio and crop each square, not stretch it.
                  top: "-22.5%",
                  width: "300%",
                  height: "145%",
                  left: i === 0 ? "0%" : i === 1 ? "-100%" : "-200%",
                }}
              />
            </View>
            <View style={s.sectorLabel}>
              <StudioIcon name={["service", "sport", "health"][i]!} size={16} />
              <Text style={s.sectorText}>{label}</Text>
            </View>
          </Pressable>
        ))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Haritada işletme keşfet"
          disabled={busy}
          onPress={onMap}
          style={({ pressed }) => [s.sector, pressed && { opacity: 0.75 }]}
        >
          <View
            style={{
              width: "100%",
              paddingTop: "69%",
              backgroundColor: "#211732",
              overflow: "hidden",
            }}
            accessible={false}
          >
            <View
              style={[
                StyleSheet.absoluteFill,
                { alignItems: "center", justifyContent: "center" },
              ]}
            >
              {(
                [
                  [-30, "28%"],
                  [25, "70%"],
                  [80, "46%"],
                ] as const
              ).map(([angle, top]) => (
                <View
                  key={angle}
                  style={{
                    position: "absolute",
                    height: 2,
                    width: "145%",
                    top,
                    backgroundColor: "#493760",
                    transform: [{ rotate: angle + "deg" }],
                  }}
                />
              ))}
              <View
                style={{
                  width: 23,
                  height: 23,
                  borderRadius: 12,
                  backgroundColor: "#7d2ada",
                  borderWidth: 2,
                  borderColor: "#dfbeff",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <View
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: 4,
                    backgroundColor: "white",
                  }}
                />
              </View>
            </View>
          </View>
          <View style={s.sectorLabel}>
            <StudioIcon name="discover" size={16} />
            <Text style={s.sectorText}>Harita</Text>
          </View>
        </Pressable>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Görsel AI danışmanlığı"
        disabled={busy}
        onPress={() => onOpen("consultation")}
        style={s.consultationHero}
      >
        <Glow />
        <View style={s.consultationCopy}>
          <View style={s.inline}>
            <StudioIcon name="spark" size={17} color="#ebd7ff" />
            <Text style={[s.eyeline, { letterSpacing: 1 }]}>GÖRSEL AI</Text>
          </View>
          <Text style={s.consultationTitle}>Görünümünü planla</Text>
          <Text style={s.consultationSummary}>Saç, cilt ve tırnak</Text>
          <View style={s.consultationAction}>
            <Text style={s.consultationActionText}>Danışmanlığı aç ›</Text>
          </View>
        </View>
        <View
          onLayout={({ nativeEvent }) => {
            const { width, height } = nativeEvent.layout;
            if (width > 0 && height > 0)
              setHeroPhoto((previous) =>
                previous.width === width && previous.height === height
                  ? previous
                  : { width, height },
              );
          }}
          style={{ width: "38%", maxWidth: 156, overflow: "hidden" }}
          accessible={false}
        >
          <Image
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            source={require("./assets/sectors.jpg")}
            accessible={false}
            resizeMode="contain"
            style={{
              position: "absolute",
              width: Math.max(heroPhoto.width, heroPhoto.height) * 3,
              height: Math.max(heroPhoto.width, heroPhoto.height),
              // Show only the beauty square, centered within the image panel.
              top:
                (heroPhoto.height -
                  Math.max(heroPhoto.width, heroPhoto.height)) /
                2,
              left:
                (heroPhoto.width -
                  Math.max(heroPhoto.width, heroPhoto.height)) /
                2,
            }}
          />
        </View>
      </Pressable>
      {next && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Yaklaşan randevuyu aç"
          disabled={busy}
          onPress={() => onOpen("bookings")}
          style={s.upcoming}
        >
          <View style={s.upcomingIcon}>
            <StudioIcon name="bookings" size={22} />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={s.kicker}>
              {next.status === "PENDING"
                ? "ONAY BEKLİYOR"
                : "YAKLAŞAN RANDEVUN"}
            </Text>
            <Text style={s.heading}>{next.serviceName}</Text>
            <Text style={s.small}>
              {next.businessName} ·{" "}
              {new Date(next.startsAt).toLocaleString("tr-TR", {
                timeZone: next.timezone,
                day: "numeric",
                month: "short",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </Text>
          </View>
          <Text style={s.action}>›</Text>
        </Pressable>
      )}
      {!visits && !error && <Text style={s.small}>Randevular yükleniyor…</Text>}
      <StudioTiles
        busy={busy}
        items={[
          ["bookings", "Randevular"],
          ["discover", "Keşfet"],
          ["passport", "Pasaport"],
          ["consultation", "Danışmanlık"],
        ]}
        open={(route) => {
          if (
            route === "bookings" ||
            route === "discover" ||
            route === "passport" ||
            route === "consultation"
          )
            onOpen(route);
        }}
      />
      {area && <LocalVenues {...area} busy={busy} onMap={onMap} />}
      {error && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={s.link}
          onPress={() => {
            setError(false);
            setRetry((n) => n + 1);
          }}
        >
          <Text style={s.action}>Randevular alınamadı · Tekrar dene</Text>
        </Pressable>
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
                    <StudioIcon name="service" size={22} />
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
                  <View style={s.call}>
                    <Text
                      style={{ fontSize: 14, fontWeight: "600", color: "#fff" }}
                    >
                      Saat seç →
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      )}
    </View>
  );
}
export function BusinessHome({
  api,
  b,
  role,
  busy,
  open,
  openVisit,
}: Base & {
  b: WorkspaceScope & {
    name: string;
    isVerified: boolean;
    coverImageUrl?: string | null;
    logoUrl?: string | null;
    city?: string | null;
    district?: string | null;
  };
  role: string;
  open: (x: { screen: Screen; section?: InsightSection }) => void;
  openVisit: (
    appointment: NonNullable<
      WorkspaceDay["calendar"]
    >["items"][number]["appointment"],
    day: string,
  ) => void;
}) {
  const s = useStudio(),
    [data, setData] = useState<WorkspaceDay>(),
    [error, setError] = useState(false),
    [rev, setRev] = useState(0);
  const [failedCover, setFailedCover] = useState<string>();
  const cover = storefront.storefront(b).cover;
  const place = [b.district, b.city].filter(Boolean).join(" · ");
  const identity = (
    <>
      {cover && cover !== failedCover ? (
        <Image
          accessible={false}
          accessibilityIgnoresInvertColors
          source={{ uri: cover }}
          resizeMode="cover"
          onError={() => setFailedCover(cover)}
          style={s.businessCover}
        />
      ) : (
        <View style={s.businessPlaceholder}>
          <StudioIcon name="workspace" size={26} />
        </View>
      )}
      <View style={{ flex: 1, gap: 4 }}>
        <Text accessibilityRole="header" style={s.heading}>
          {b.name}
        </Text>
        {!!place && <Text style={s.small}>{place}</Text>}
        <Text style={s.small}>
          {b.isVerified ? "Doğrulanmış işletme" : "Doğrulama bekleniyor"}
        </Text>
      </View>
      {b.canManageSchedule && (
        <Text aria-hidden style={s.action}>
          ›
        </Text>
      )}
    </>
  );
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
      {b.canManageSchedule ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={b.name + " işletme ayarları"}
          disabled={busy}
          onPress={() => open({ screen: "setup" })}
          style={s.businessIdentity}
        >
          {identity}
        </Pressable>
      ) : (
        <View style={s.businessIdentity}>{identity}</View>
      )}
      <Text style={s.kicker}>{data?.date ?? "Gün özeti"}</Text>
      {data?.money && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => open({ screen: "insights", section: "cash" })}
          style={s.hero}
        >
          <Glow />
          <View style={s.inline}>
            <StudioIcon name="chart" size={20} color="#e6caff" />
            <Text style={s.eyeline}>GÜNLÜK TAHSİLAT</Text>
          </View>
          {data.money.totals.map((t) => (
            <View key={t.gross} style={{ gap: 4 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 14,
                }}
              >
                {!!t.breakdown?.length && (
                  <TenderRing
                    parts={t.breakdown}
                    center={s.hero.backgroundColor}
                  />
                )}
                <View
                  style={{
                    flexBasis: 145,
                    paddingLeft: 10,
                    flexGrow: 1,
                    gap: 6,
                  }}
                >
                  <Text style={s.white}>{t.gross}</Text>
                  <Text style={s.whiteSmall}>İade sonrası {t.net}</Text>
                </View>
              </View>
              {!!t.breakdown?.length && (
                <>
                  <View style={s.legend}>
                    {t.breakdown.map((part) => (
                      <View
                        key={part.label}
                        style={{ flexGrow: 1, maxWidth: "100%", gap: 3 }}
                      >
                        <View style={s.inline}>
                          <View
                            style={{
                              width: 7,
                              height: 7,
                              borderRadius: 4,
                              backgroundColor: tenderColor(part.method),
                            }}
                          />
                          <Text style={s.legendLabel}>{part.label}</Text>
                        </View>
                        <Text style={s.value}>{part.amount}</Text>
                      </View>
                    ))}
                  </View>
                </>
              )}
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
      <View style={s.metrics}>
        {data?.calendar && (
          <Pressable
            style={s.cell}
            accessibilityRole="button"
            disabled={busy}
            onPress={() => open({ screen: "bookings" })}
          >
            <View style={s.inline}>
              <StudioIcon name="bookings" size={17} />
              <Text style={s.metricLabel}>Randevu</Text>
            </View>
            <Text style={s.heading}>
              {data.calendar.counts.all}
              {data.calendar.more ? "+" : ""}
            </Text>
            <Text style={s.metricLabel}>
              {data.calendar.remaining}
              {data.calendar.more ? "+" : ""} gün içinde kalan
            </Text>
          </Pressable>
        )}
        {data && data.capacity !== undefined && (
          <View style={s.cell}>
            <View style={s.inline}>
              <StudioIcon name="chart" size={17} />
              <Text style={s.metricLabel}>Doluluk</Text>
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
              <Text style={s.metricLabel}>Kritik stok</Text>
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
        <View style={s.card}>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => open({ screen: "bookings" })}
            style={{
              minHeight: 44,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <Text style={s.heading}>Yaklaşan randevular</Text>
            <Text style={s.action}>Tümü ›</Text>
          </Pressable>
          {data.calendar.items.map((x) => (
            <Pressable
              key={x.id}
              accessibilityRole="button"
              accessibilityLabel={`${x.customer || x.name} · ${x.time} · Ziyareti aç`}
              disabled={busy}
              onPress={() => openVisit(x.appointment, data.day)}
              style={s.agenda}
            >
              <StudioIcon name="bookings" size={20} />
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: "600" }}>
                  {x.customer || x.name}
                </Text>
                {(x.customer || x.staff) && (
                  <Text style={s.small}>
                    {[x.customer ? x.name : null, x.staff]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                )}
              </View>
              <View style={s.time}>
                <Text style={s.action}>{x.time}</Text>
              </View>
            </Pressable>
          ))}
          {data.calendar.more ? (
            <Text style={s.small}>İlk 50 kayıt · Tümünü gör</Text>
          ) : (
            !data.calendar.items.length && (
              <Text style={s.small}>Bekleyen randevu yok</Text>
            )
          )}
        </View>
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
  items,
  more,
  ready,
}: {
  items: readonly PassportEntry[];
  more: boolean;
  ready: boolean;
}) {
  const s = useStudio();
  const count = items.length;
  const products = passportUsedProducts(items);
  const latest = items
    .map(passportVisitDate)
    .sort((a, b) => Date.parse(b.instant) - Date.parse(a.instant))[0];
  return (
    <View style={s.hero}>
      <Glow />
      <View style={s.inline}>
        <StudioIcon name="passport" size={22} color="#e6caff" />
        <Text style={s.eyeline}>BEAUTY PASSPORT</Text>
      </View>
      <Text style={s.white}>Güzellik Pasaportun</Text>
      <Text style={s.whiteSmall}>
        Hizmetlerin ve bakım sonuçların bir arada.
      </Text>
      {ready && (
        <View style={[s.row, { alignItems: "flex-start", marginTop: 5 }]}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.whiteSmall}>Bakım kaydı</Text>
            <Text style={s.white}>
              {count}
              {more ? "+" : ""}
            </Text>
          </View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={s.whiteSmall}>Ürün adı</Text>
            <Text style={s.white}>{products.length}</Text>
          </View>
          {!!latest && (
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.whiteSmall}>Son kayıt</Text>
              <Text style={[s.whiteSmall, { fontWeight: "700", fontSize: 17 }]}>
                {latest.day} {latest.month}
              </Text>
            </View>
          )}
        </View>
      )}
      {ready && more && (
        <Text style={s.whiteSmall}>Yüklenen kayıtların özeti</Text>
      )}
    </View>
  );
}
const useStudio = createThemedStyles((p) =>
  StyleSheet.create({
    stack: { gap: 11 },
    sector: {
      flex: 1,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 15,
      overflow: "hidden",
    },
    sectorLabel: {
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      paddingVertical: 9,
    },
    sectorText: { fontSize: 12, fontWeight: "500", textAlign: "center" },
    call: {
      alignSelf: "flex-start",
      marginTop: 4,
      borderRadius: 12,
      paddingVertical: 8,
      paddingHorizontal: 14,
      backgroundColor: p.primary,
    },
    legend: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 10,
      marginVertical: 7,
    },
    legendLabel: { fontSize: 12, color: "#e8dcfa" },
    value: {
      fontSize: 14,
      color: "#fff",
      fontWeight: "600",
      fontVariant: ["tabular-nums"],
    },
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
      backgroundColor: p.background === "#06060d" ? "#191129" : "#49305e",
      overflow: "hidden",
      borderRadius: 19,
      padding: 16,
      gap: 7,
      borderWidth: 1,
      borderColor: p.border,
      borderTopWidth: 1,
      borderTopColor: p.lavender,
    },
    consultationHero: {
      backgroundColor: p.background === "#06060d" ? "#191129" : "#49305e",
      overflow: "hidden",
      borderRadius: 19,
      borderWidth: 1,
      borderColor: p.border,
      borderTopColor: p.lavender,
      flexDirection: "row",
      minHeight: 142,
      alignItems: "stretch",
    },
    consultationCopy: {
      flex: 1,
      minWidth: 0,
      padding: 13,
      gap: 5,
      justifyContent: "center",
    },
    consultationTitle: {
      fontSize: 21,
      lineHeight: 26,
      fontWeight: "700",
      color: "#fff",
    },
    consultationSummary: { color: "#eee3fd", fontSize: 13 },
    consultationAction: {
      alignSelf: "flex-start",
      minHeight: 44,
      justifyContent: "center",
      borderRadius: 12,
      paddingHorizontal: 12,
      backgroundColor: p.primary,
    },
    consultationActionText: { color: "#fff", fontSize: 13, fontWeight: "700" },
    upcoming: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      padding: 11,
      minHeight: 72,
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 16,
    },
    upcomingIcon: {
      width: 44,
      height: 44,
      borderRadius: 13,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: p.raised,
    },
    businessIdentity: {
      backgroundColor: p.surface,
      borderWidth: 1,
      borderColor: p.border,
      borderRadius: 18,
      padding: 10,
      gap: 12,
      flexDirection: "row",
      alignItems: "center",
      minHeight: 68,
    },
    businessCover: {
      width: 74,
      height: 62,
      borderRadius: 11,
      backgroundColor: p.field,
    },
    businessPlaceholder: {
      width: 74,
      height: 62,
      borderRadius: 11,
      backgroundColor: p.raised,
      justifyContent: "center",
      alignItems: "center",
    },
    kicker: {
      letterSpacing: 2,
      color: p.lavender,
      fontSize: 11,
      fontWeight: "700",
    },
    title: { fontSize: 26, fontWeight: "700", letterSpacing: -1 },
    heading: { fontWeight: "700", fontSize: 18 },
    white: {
      fontWeight: "700",
      fontSize: 25,
      color: "#fff",
      fontVariant: ["tabular-nums"],
      letterSpacing: -0.6,
    },
    whiteSmall: { fontSize: 14, color: "#eee3fd" },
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
    metrics: { flexDirection: "row", gap: 7, flexWrap: "wrap" },
    metricLabel: { color: p.muted, fontSize: 13, flexShrink: 1 },
    cell: {
      flexGrow: 1,
      flexBasis: 94,
      padding: 10,
      borderRadius: 18,
      gap: 6,
      backgroundColor: p.surface,
      minHeight: 90,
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
      padding: 14,
      width: 248,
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
