import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import type { MvpApiClient, discoveryCategories } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { planCategories } from "./care-catalog";
import type { Area } from "./care-plan";
export type BrowsePlan = (
  filter?: discoveryCategories.DiscoveryCategoryFilter,
) => void;
export function PlanDiscovery({
  api,
  area,
  goal,
  busy,
  browse,
}: {
  api: MvpApiClient;
  area: Area;
  goal: string;
  busy: boolean;
  browse: BrowsePlan;
}) {
  const p = useOrzellPalette();
  const [term, set] = useState(goal);
  const [open, show] = useState(false);
  const [loading, wait] = useState(false);
  const [options, display] = useState<ReturnType<typeof planCategories>>();
  const [failed, fail] = useState(false);
  const lock = useRef(false);
  async function lookup() {
    if (lock.current || busy) return;
    lock.current = true;
    show(true);
    wait(true);
    fail(false);
    display(undefined);
    try {
      const catalog = await api.request<unknown>("/categories/discovery");
      display(planCategories(catalog, area, term));
    } catch {
      fail(true);
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const action = (title: string, onPress: () => void) => (
    <Pressable
      disabled={loading || busy}
      accessibilityRole="button"
      style={{ minHeight: 44, justifyContent: "center" }}
      onPress={onPress}
    >
      <Text style={{ color: p.lavender, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
  return (
    <View style={{ paddingHorizontal: 10 }}>
      {action(
        open
          ? "Eşleştirmeyi kapat"
          : { hair: "Saç", skin: "Cilt", nail: "Tırnak" }[area] +
              " hedefimle hizmet bul ›",
        () => (open ? show(false) : void lookup()),
      )}
      {open && (
        <>
          <Text style={{ color: p.muted, fontSize: 13 }}>
            Hedefin cihazında karşılaştırılır. Seçtiğin kategoriyle arama
            yapılır. Fotoğrafın ve bakım notların gönderilmez.
          </Text>
          {loading && <Text>Katalog kontrol ediliyor…</Text>}
          {failed && (
            <Text accessibilityRole="alert">Katalog doğrulanamadı.</Text>
          )}
          {options?.length === 0 && (
            <Text>
              Bu hedef için doğrudan eşleşme yok. Bir hizmet adı yaz veya
              kategorilerden seç.
            </Text>
          )}
          {!!options?.length && (
            <Text>Yazdığın hizmet adı katalogda bulundu.</Text>
          )}
          {options?.map((item) => (
            <View key={item.id}>
              {action(item.label + " ›", () => browse(item))}
            </View>
          ))}
          <TextInput
            accessibilityLabel="Aradığım hizmet"
            style={{
              minHeight: 44,
              padding: 10,
              borderRadius: 12,
              color: p.text,
              backgroundColor: p.field,
            }}
            editable={!loading && !busy}
            maxLength={120}
            value={term}
            onChangeText={(v) => {
              set(v);
              display(undefined);
              fail(false);
            }}
          />
          {action("Hizmet adını eşleştir", () => void lookup())}
          {action("Tüm kategorileri keşfet ›", () => browse())}
        </>
      )}
    </View>
  );
}
