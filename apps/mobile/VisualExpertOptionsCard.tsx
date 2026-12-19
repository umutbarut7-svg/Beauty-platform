import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type {
  MvpApiClient,
  MvpCatalog,
  MvpVisualSession,
  VisualExpertOptions,
  DesiredLookExpertScope,
} from "@beauty-platform/types";
import {
  readVisualExperts,
  visualCosmeticServiceTerm,
  visualTargetCosmeticServiceTerm,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";
import { withExpertOption } from "./visual-expert-options";

export function VisualExpertOptionsCard({
  api,
  session,
  busy,
  scope,
  choose,
  target,
}: {
  api: MvpApiClient;
  session: MvpVisualSession;
  busy: boolean;
  scope: () => () => boolean;
  target?: DesiredLookExpertScope;
  choose: (
    catalog: MvpCatalog,
    serviceId: string,
    staffId: string,
  ) => Promise<void>;
}) {
  const palette = useOrzellPalette();
  const term = (
    target ? visualTargetCosmeticServiceTerm : visualCosmeticServiceTerm
  )(session.area, target?.serviceTerm ?? session.output?.searchQuery ?? "");
  const [options, setOptions] = useState<VisualExpertOptions>();
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const epoch = useRef(0);
  const lock = useRef(false);
  useEffect(
    () => () => {
      epoch.current++;
    },
    [],
  );
  if (!term || session.status !== "PLAN") return null;
  const operate = async (action: (current: () => boolean) => Promise<void>) => {
    if (busy || lock.current) return;
    lock.current = true;
    const rev = ++epoch.current,
      permitted = scope();
    const current = () => epoch.current === rev && permitted();
    setLoading(true);
    setMessage("");
    try {
      await action(current);
    } catch {
      if (current()) {
        setOptions(undefined);
        setMessage("Uzman seçenekleri doğrulanamadı.");
      }
    } finally {
      lock.current = false;
      if (epoch.current === rev) setLoading(false);
    }
  };
  const action = (title: string, onPress: () => void) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: loading || busy }}
      disabled={loading || busy}
      onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: 8 }}
    >
      <Text style={{ color: palette.lavender, fontWeight: "700" }}>
        {title}
      </Text>
    </Pressable>
  );
  const load = () =>
    void operate(async (current) => {
      setOptions(undefined);
      const value = await readVisualExperts(api, session, current, target);
      if (current()) {
        setOptions(value ?? undefined);
        if (!value) setMessage("Rapor veya izin artık geçerli değil.");
      }
    });
  return (
    <View
      style={{
        borderColor: palette.border,
        borderWidth: 1,
        borderRadius: 16,
        backgroundColor: palette.surface,
        gap: 8,
        padding: 12,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <StudioIcon name="service" size={18} />
        <Text style={{ fontWeight: "700", flex: 1 }}>
          Uygun uzman seçenekleri
        </Text>
      </View>
      <Text style={{ color: palette.muted, fontSize: 13 }}>
        {term} ·{" "}
        {target
          ? "Senin seçtiğin hedef hizmet; AI uygunluk kararı değil."
          : "Doğrulanmış işletmelerdeki güncel hizmet atamaları ve kayıtlı deneyim."}
      </Text>
      {action(options ? "Uzmanları yenile" : "Uzmanları göster", load)}
      {options &&
        action("Kapat", () => {
          epoch.current++;
          setOptions(undefined);
          setMessage("");
        })}
      {loading && (
        <Text accessibilityLiveRegion="polite">
          Güncel bilgiler kontrol ediliyor…
        </Text>
      )}
      {message ? <Text accessibilityRole="alert">{message}</Text> : null}
      {options?.status === "CONSULTATION_UNCLEAR" && (
        <Text>
          Hizmet hedefi netleşmeden otomatik uzman seçilmez. Kataloğu kendin
          inceleyebilirsin.
        </Text>
      )}
      {options?.status === "NO_MATCH" && (
        <Text>
          Bu hizmet için doğrulanmış, güncel uzman seçeneği bulunamadı.
        </Text>
      )}
      {options?.truncated && (
        <Text style={{ color: palette.muted, fontSize: 12 }}>
          Sınırlı seçenek listesi; tüm uzmanların sıralaması değildir.
        </Text>
      )}
      {options?.items.map((item) => (
        <View
          key={item.businessId + ":" + item.serviceId + ":" + item.staffId}
          style={{
            backgroundColor: palette.raised,
            padding: 10,
            borderRadius: 12,
            gap: 5,
          }}
        >
          <Text style={{ fontWeight: "700" }}>{item.staffName}</Text>
          <Text>
            {item.businessName} · {item.serviceName}
          </Text>
          {item.cities.length > 0 && (
            <Text style={{ color: palette.muted }}>
              {item.cities.join(", ")}
            </Text>
          )}
          <Text style={{ color: palette.muted, fontSize: 12 }}>
            Aktif hizmet ataması
            {item.completedAppointments > 0
              ? " · " +
                item.completedAppointments +
                " tamamlanmış hizmet randevusu"
              : " · kayıtlı deneyim sayısı yok"}
          </Text>
          {item.rating && (
            <Text style={{ fontSize: 12 }}>
              ORZELL müşteri değerlendirmesi: {item.rating.average.toFixed(1)} /
              5 ({item.rating.count})
            </Text>
          )}
          {item.approvedPortfolioCount > 0 && (
            <Text style={{ color: palette.muted, fontSize: 12 }}>
              {item.approvedPortfolioCount} onaylı portföy bağlantısı
            </Text>
          )}
          {action(
            "Bu uzmanla randevu seç",
            () =>
              void operate(async (current) =>
                withExpertOption(
                  api,
                  session,
                  item,
                  current,
                  () => {
                    setOptions(undefined);
                    setMessage(
                      "Uzman veya izin artık geçerli değil. Listeyi yeniden kontrol et.",
                    );
                  },
                  choose,
                  target,
                ),
              ),
          )}
        </View>
      ))}
      {options?.status === "OPTIONS" && (
        <Text style={{ color: palette.muted, fontSize: 12 }}>
          Randevu ve işlem uygunluğu sonraki adımda kontrol edilir. Tıbbi yetki
          veya sonuç garantisi değildir.
        </Text>
      )}
    </View>
  );
}
