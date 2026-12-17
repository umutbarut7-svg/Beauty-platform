import { useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import type { MvpApiClient, discoveryCategories } from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";
import { StudioIcon } from "./StudioIcon";
import { planDiscoveryChoices } from "./care-catalog";
import type { Area } from "./care-plan";

export type BrowsePlan = (
  filter?: discoveryCategories.DiscoveryCategoryFilter,
) => void;
const areaLabels = { hair: "Saç", skin: "Cilt", nail: "Tırnak" } as const;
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
  const [editing, edit] = useState(false);
  const [choices, display] =
    useState<ReturnType<typeof planDiscoveryChoices>>();
  const [expanded, expand] = useState(false);
  const [failed, fail] = useState(false);
  const lock = useRef(false);
  async function lookup() {
    if (lock.current || busy) return;
    lock.current = true;
    show(true);
    wait(true);
    fail(false);
    display(undefined);
    expand(false);
    try {
      // Only the public catalogue is requested. The goal stays on this device.
      const catalog = await api.request<unknown>("/categories/discovery");
      const matches = planDiscoveryChoices(catalog, area, term);
      display(matches);
      edit(!matches.exact.length && !matches.manual.length);
    } catch {
      fail(true);
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  const disabled = loading || busy;
  const manual = !!choices && !choices.exact.length;
  const options = choices?.exact.length ? choices.exact : choices?.manual;
  const visibleOptions = manual && !expanded ? options?.slice(0, 6) : options;
  const action = (title: string, onPress: () => void) => (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={{ minHeight: 44, justifyContent: "center" }}
      onPress={onPress}
    >
      <Text style={{ color: p.lavender, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
  return (
    <View
      style={{
        backgroundColor: p.surface,
        borderColor: p.border,
        borderWidth: 1,
        borderRadius: 16,
        padding: 12,
        marginVertical: 4,
        gap: 6,
      }}
    >
      <Pressable
        disabled={disabled}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        accessibilityLabel={
          open
            ? "Eşleştirmeyi kapat"
            : areaLabels[area] + " hedefimle hizmet bul"
        }
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          minHeight: 44,
        }}
        onPress={() => (open ? show(false) : void lookup())}
      >
        <View
          style={{
            alignItems: "center",
            justifyContent: "center",
            width: 36,
            height: 36,
            borderRadius: 12,
            backgroundColor: p.raised,
          }}
        >
          <StudioIcon name="discover" size={18} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: "700" }}>
            {areaLabels[area]} hedefimle hizmet bul
          </Text>
          <Text style={{ color: p.muted, fontSize: 12 }}>
            {open ? "Eşleştirmeyi kapat" : "Yayımlanmış katalogdan seç"}
          </Text>
        </View>
        <Text style={{ color: p.lavender }}>{open ? "−" : "›"}</Text>
      </Pressable>
      {open && (
        <>
          <Text style={{ color: p.muted, fontSize: 13 }}>
            Hedefin cihazında karşılaştırılır. Fotoğrafın ve bakım notların
            gönderilmez.
          </Text>
          {loading && (
            <Text accessibilityLiveRegion="polite">
              Katalog kontrol ediliyor…
            </Text>
          )}
          {failed && (
            <>
              <Text accessibilityRole="alert">Katalog doğrulanamadı.</Text>
              {action("Kataloğu yeniden kontrol et", () => void lookup())}
            </>
          )}
          {options?.length === 0 && (
            <Text>
              Bu hedef için doğrudan eşleşme yok. Bir hizmet adı yaz veya
              kategorilerden seç.
            </Text>
          )}
          {!!options?.length && (
            <Text style={{ fontSize: 13, fontWeight: "600" }}>
              {manual
                ? "Doğrudan eşleşme yok. Bu alandaki hizmetlerden kendin seç."
                : "Yazdığın hizmet adı katalogda bulundu."}
            </Text>
          )}
          {visibleOptions?.map((item) => (
            <Pressable
              key={item.id}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
              accessibilityLabel={item.label + " hizmetini keşfet"}
              onPress={() => browse(item)}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                minHeight: 48,
                padding: 10,
                borderRadius: 12,
                backgroundColor: p.raised,
              }}
            >
              <StudioIcon name="service" size={17} />
              <Text style={{ flex: 1, fontWeight: "600" }}>{item.label}</Text>
              <Text style={{ color: p.lavender }}>›</Text>
            </Pressable>
          ))}
          {manual &&
            !expanded &&
            (options?.length ?? 0) > 6 &&
            action("Daha fazla hizmet", () => expand(true))}
          {!loading &&
            !editing &&
            !failed &&
            action("Farklı hizmet ara", () => edit(true))}
          {!loading && editing && (
            <>
              <TextInput
                accessibilityLabel="Aradığım hizmet"
                style={{
                  minHeight: 44,
                  padding: 10,
                  borderRadius: 12,
                  color: p.text,
                  backgroundColor: p.field,
                }}
                editable={!disabled}
                maxLength={120}
                value={term}
                onChangeText={(v) => {
                  set(v);
                  display(undefined);
                  expand(false);
                  fail(false);
                }}
              />
              {action("Hizmet adını eşleştir", () => void lookup())}
            </>
          )}
          {action("Tüm kategorileri keşfet ›", () => browse())}
        </>
      )}
    </View>
  );
}
