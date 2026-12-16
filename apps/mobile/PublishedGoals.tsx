import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import type { MvpApiClient } from "@beauty-platform/types";
import { goalLabels, publishedOptions, type Goal } from "./care-catalog";
import type { BrowsePlan } from "./PlanDiscovery";
import { StudioIcon } from "./StudioIcon";
import { AppText as Text, useOrzellPalette } from "./ui";

export function PublishedGoals({
  api,
  busy,
  browse,
}: {
  api: MvpApiClient;
  busy: boolean;
  browse: BrowsePlan;
}) {
  const p = useOrzellPalette();
  const [expanded, expand] = useState(false);
  const [selected, select] = useState<Goal>();
  const [result, set] = useState<ReturnType<typeof publishedOptions>>();
  const [failed, fail] = useState(false);
  const request = useRef(0);
  async function choose(id: Goal) {
    const token = ++request.current;
    set(undefined);
    fail(false);
    if (selected === id && !failed) {
      select(undefined);
      return;
    }
    select(id);
    if (id === "health") {
      set([]);
      return;
    }
    try {
      const catalog = await api.request<unknown>("/categories/discovery");
      if (token === request.current) set(publishedOptions(catalog, id));
    } catch {
      if (token === request.current) fail(true);
    }
  }
  return (
    <View
      style={{
        padding: 12,
        gap: 8,
        backgroundColor: p.surface,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: p.border,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Hizmet ve uzman keşfet"
        accessibilityState={{ expanded }}
        disabled={busy}
        onPress={() => {
          ++request.current;
          select(undefined);
          set(undefined);
          fail(false);
          expand(!expanded);
        }}
        style={{
          minHeight: 44,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <StudioIcon name="consultation" size={20} />
        <Text style={{ flex: 1, fontWeight: "600", fontSize: 16 }}>
          Hizmet ve uzman keşfet
        </Text>
        <Text style={{ color: p.lavender, fontSize: 19 }}>
          {expanded ? "−" : "+"}
        </Text>
      </Pressable>
      {expanded && (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {goalLabels.map(({ id, label }) => (
              <Pressable
                key={id}
                accessibilityLabel={label}
                accessibilityRole="button"
                accessibilityState={{ expanded: selected === id }}
                disabled={busy}
                onPress={() => void choose(id)}
                style={{
                  flexBasis: "46%",
                  flexGrow: 1,
                  margin: 3,
                  borderRadius: 13,
                  backgroundColor: selected === id ? p.raised : p.field,
                  minHeight: 48,
                  flexDirection: "row",
                  alignItems: "center",
                  padding: 9,
                }}
              >
                <StudioIcon
                  name={
                    id === "fitness" || id === "wellness"
                      ? "sport"
                      : id === "health"
                        ? "health"
                        : id === "consultation"
                          ? "consultation"
                          : id === "skin"
                            ? "spark"
                            : "service"
                  }
                  size={17}
                />
                <Text
                  style={{
                    flex: 1,
                    marginLeft: 7,
                    fontWeight: "600",
                    color: selected === id ? p.lavender : p.text,
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            ))}
          </View>
          {selected && (
            <>
              {selected === "consultation" && (
                <Text style={{ color: p.muted, lineHeight: 19 }}>
                  Yalnızca görüşme hizmetleri. Tıbbi işlem önerilmez. Uzmanın
                  tıbbi yetkisi bu listede doğrulanmıyor. İşletme doğrulaması
                  uzman yetkisi anlamına gelmez.
                </Text>
              )}
              {selected === "health" ? (
                <Text style={{ color: p.muted, lineHeight: 19 }}>
                  Sağlık uzmanlarının mesleki yetkisi doğrulanana kadar kişisel
                  eşleştirme kapalı. Tıbbi teşhis veya tedavi önerisi
                  oluşturulmaz.
                </Text>
              ) : failed ? (
                <Text accessibilityRole="alert">
                  Katalog yüklenemedi. Tekrar denemek için seçimine dokun.
                </Text>
              ) : !result ? (
                <Text>Katalog kontrol ediliyor…</Text>
              ) : result.length === 0 ? (
                <Text>Bu seçimle eşleşen etkin katalog türü bulunamadı.</Text>
              ) : (
                <Text style={{ color: p.muted, lineHeight: 19 }}>
                  Seçtiğin alandaki katalog türleri. Yayımlanmış hizmetleri,
                  işletmeleri ve güncel fiyatları görmek için seç.
                </Text>
              )}
              {result?.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => browse(item)}
                  style={{
                    minHeight: 48,
                    borderTopWidth: 1,
                    borderColor: p.border,
                    justifyContent: "center",
                  }}
                >
                  <Text style={{ fontWeight: "600", color: p.lavender }}>
                    {item.label} ›
                  </Text>
                </Pressable>
              ))}
            </>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => browse()}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text style={{ color: p.lavender }}>Tüm kategoriler ›</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}
