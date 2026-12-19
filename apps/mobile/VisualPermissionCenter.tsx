import { useEffect, useRef, useState } from "react";
import { AppState, Platform, View } from "react-native";
import {
  activeWindow,
  appendVisualPermissionPage,
  readVisualPermissionPage,
  scheduleVisualExpiry,
  VISUAL_AREAS,
  withdrawVisualPermission,
  type MvpApiClient,
  type VisualArea,
  type VisualPermission,
  type VisualPermissionPage,
} from "@beauty-platform/types";
import { ActionButton } from "./ActionButton";
import { StudioIcon } from "./StudioIcon";
import { AppText as Text, useOrzellPalette } from "./ui";

const labels: Record<VisualArea, string> = {
  HAIR: "Saç",
  SKIN: "Cilt",
  NAIL: "Tırnak",
};
const title = (item: VisualPermission) =>
  item.purpose === "DESIRED_LOOK"
    ? "Hedef görünüm fotoğrafı"
    : item.reusable
      ? "Yeniden kullanılabilir analiz izni"
      : "Tek fotoğraf analiz izni";
const foreground = () =>
  (!AppState.currentState || AppState.currentState === "active") &&
  (Platform.OS !== "web" ||
    typeof document === "undefined" ||
    !document.hidden);

export function VisualPermissionCenter({
  api,
  busy,
  run,
  onInvalidate,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  onInvalidate: () => void;
}) {
  const p = useOrzellPalette();
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState<VisualArea>("HAIR");
  const [page, setPage] = useState<VisualPermissionPage>();
  const [selected, setSelected] = useState<VisualPermission>();
  const [message, setMessage] = useState("");
  const revision = useRef(0);
  const current = (token: number) => token === revision.current && foreground();
  function clear() {
    revision.current++;
    setPage(undefined);
    setSelected(undefined);
    setMessage("");
  }
  useEffect(() => {
    const hide = () => {
      if (!foreground()) clear();
    };
    const close = () => clear();
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") clear();
    });
    if (Platform.OS === "web" && typeof document !== "undefined")
      document.addEventListener("visibilitychange", hide);
    if (Platform.OS === "web" && typeof window !== "undefined")
      window.addEventListener("pagehide", close);
    return () => {
      revision.current++;
      listener.remove();
      if (Platform.OS === "web" && typeof document !== "undefined")
        document.removeEventListener("visibilitychange", hide);
      if (Platform.OS === "web" && typeof window !== "undefined")
        window.removeEventListener("pagehide", close);
    };
  }, []);
  useEffect(() => {
    if (!page?.items.length) return;
    const earliest = page.items.reduce((a, b) =>
      Date.parse(a.expiresAt) <= Date.parse(b.expiresAt) ? a : b,
    );
    return scheduleVisualExpiry(earliest.expiresAt, clear);
  }, [page]);

  async function load(nextArea: VisualArea, more = false) {
    const previous = more ? page : undefined;
    if (
      !foreground() ||
      (more && (!previous?.nextCursor || previous.area !== nextArea))
    )
      return;
    setArea(nextArea);
    setSelected(undefined);
    setMessage("");
    if (!more) setPage(undefined);
    const token = ++revision.current;
    try {
      const next = await readVisualPermissionPage(
        api,
        nextArea,
        previous?.nextCursor ?? undefined,
      );
      if (current(token))
        setPage(previous ? appendVisualPermissionPage(previous, next) : next);
    } catch {
      if (current(token)) {
        clear();
        setMessage("İzinler doğrulanamadı. Listeyi yeniden açın.");
      }
    }
  }

  async function withdraw() {
    const permission = selected;
    if (
      !permission ||
      !foreground() ||
      !activeWindow(permission.expiresAt) ||
      !page?.items.some((item) => item === permission && item.area === area)
    ) {
      clear();
      setMessage("İzin artık doğrulanamıyor. Listeyi yenileyin.");
      return;
    }
    // Invalidate all local private visual panels before sending the user's
    // explicit revocation, including when the response is lost.
    clear();
    const token = revision.current;
    onInvalidate();
    try {
      await withdrawVisualPermission(api, permission);
      if (current(token))
        setMessage(
          "İzin geri çekildi. Bağlı erişim kapatıldı; fiziksel silme bekleniyor.",
        );
    } catch {
      if (current(token))
        setMessage(
          "Geri çekme doğrulanamadı. Tekrar işlem yapmadan izin listesini yenileyin.",
        );
    }
  }

  return (
    <View
      style={{
        gap: 10,
        backgroundColor: p.surface,
        borderColor: p.border,
        borderWidth: 1,
        borderRadius: 18,
        padding: 14,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="passport" size={19} />
        <Text accessibilityRole="header" style={{ fontWeight: "700" }}>
          Fotoğraf izinlerim
        </Text>
      </View>
      {!open ? (
        <ActionButton
          title="İzinleri yönet"
          disabled={busy}
          onPress={() => setOpen(true)}
        />
      ) : (
        <>
          <Text style={{ color: p.muted }}>
            Analiz kapalı olsa bile saç, cilt ve tırnak izinlerini ayrı ayrı
            yönetebilirsin.
          </Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {VISUAL_AREAS.map((value) => (
              <View key={value} style={{ flex: 1 }}>
                <ActionButton
                  title={(area === value ? "✓ " : "") + labels[value]}
                  accessibilityLabel={labels[value] + " izinleri"}
                  disabled={busy}
                  onPress={() => void run(() => load(value))}
                />
              </View>
            ))}
          </View>
          <ActionButton
            title={page ? "İzinleri yenile" : "İzinleri göster"}
            disabled={busy}
            onPress={() => void run(() => load(area))}
          />
          {!!message && <Text accessibilityRole="alert">{message}</Text>}
          {page && page.items.length === 0 && !page.nextCursor && (
            <Text>Bu alanda geçerli fotoğraf izni bulunamadı.</Text>
          )}
          {page?.items.map((item) => (
            <View
              key={item.id}
              style={{
                gap: 6,
                borderColor: p.border,
                borderWidth: 1,
                borderRadius: 14,
                padding: 12,
                backgroundColor: p.field,
              }}
            >
              <Text style={{ fontWeight: "600" }}>{title(item)}</Text>
              <Text style={{ color: p.muted, fontSize: 12 }}>
                Verildi: {new Date(item.createdAt).toLocaleString("tr-TR")} ·
                Son kullanım: {new Date(item.expiresAt).toLocaleString("tr-TR")}
              </Text>
              {selected === item ? (
                <>
                  <Text>
                    {item.purpose === "DESIRED_LOOK"
                      ? "Bu hedef fotoğrafının ve bağlı karşılaştırmanın erişimi kapanacak."
                      : "Bu izinle oluşturulan fotoğrafların ve bağlı raporların erişimi kapanacak."}
                  </Text>
                  <ActionButton
                    title="Geri çekmeyi onayla"
                    disabled={busy}
                    onPress={() => void run(withdraw)}
                  />
                  <ActionButton
                    title="Vazgeç"
                    disabled={busy}
                    onPress={() => setSelected(undefined)}
                  />
                </>
              ) : (
                <ActionButton
                  title="İzni geri çek"
                  accessibilityLabel={title(item) + " için izni geri çek"}
                  disabled={busy}
                  onPress={() => setSelected(item)}
                />
              )}
            </View>
          ))}
          {page?.nextCursor && (
            <ActionButton
              title="Daha eski izinleri göster"
              disabled={busy}
              onPress={() => void run(() => load(area, true))}
            />
          )}
          <ActionButton
            title="Kapat"
            disabled={busy}
            onPress={() => {
              clear();
              setOpen(false);
            }}
          />
        </>
      )}
    </View>
  );
}
