import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { AppText as Text, useOrzellPalette } from "./ui";

export function StorefrontSections({
  services,
  products,
  busy,
}: {
  services: ReactNode;
  products?: ReactNode;
  busy: boolean;
}) {
  const p = useOrzellPalette();
  const [active, setActive] = useState<"services" | "products">("services");
  const [productsOpened, setProductsOpened] = useState(false);
  const showProducts = !!products && active === "products";

  return (
    <View style={{ gap: 10 }}>
      {products && (
        <View
          accessibilityRole="tablist"
          accessibilityLabel="İşletme vitrini"
          style={{
            flexDirection: "row",
            gap: 4,
            padding: 4,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: p.border,
            backgroundColor: p.field,
          }}
        >
          {(["services", "products"] as const).map((section) => {
            const selected =
              section === (showProducts ? "products" : "services");
            return (
              <Pressable
                key={section}
                accessibilityRole="tab"
                aria-selected={selected}
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => {
                  setActive(section);
                  if (section === "products") setProductsOpened(true);
                }}
                style={{
                  flex: 1,
                  alignItems: "center",
                  justifyContent: "center",
                  minHeight: 44,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: selected ? p.lavender : "transparent",
                  backgroundColor: selected ? p.raised : p.field,
                }}
              >
                <Text
                  style={{
                    fontWeight: "600",
                    color: selected ? p.lavender : p.muted,
                  }}
                >
                  {section === "services" ? "Hizmetler" : "Ürünler"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <View style={{ gap: 10, display: showProducts ? "none" : "flex" }}>
        {services}
      </View>
      {productsOpened && products && (
        <View style={{ display: showProducts ? "flex" : "none" }}>
          {products}
        </View>
      )}
    </View>
  );
}
