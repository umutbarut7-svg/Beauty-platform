import type { PickupScope } from "./pickup-recovery";
import { ProductOrders } from "./ProductOrders";
import { useState } from "react";
import { TextInput, View } from "react-native";
import type {
  bookingBasket,
  MvpApiClient,
  PublicProduct,
  productOrders,
} from "@beauty-platform/types";
import { AppText as Text, useOrzellPalette } from "./ui";

export function PublicProducts({
  recovery,
  onCheckoutSettled,
  api,
  businessId,
  add,
  currency,
  reviewed,
  appointmentProducts,
  onProducts,
  busy,
  run,
}: {
  recovery: PickupScope;
  onCheckoutSettled: () => void;
  api: MvpApiClient;
  businessId: string;
  add?: (item: PublicProduct) => void;
  currency?: string;
  appointmentProducts?: readonly bookingBasket.RequestedProduct[];
  reviewed?: productOrders.Review[];
  onProducts?: (items: productOrders.Review[]) => void;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const p = useOrzellPalette();
  const [query, setQuery] = useState("");
  return (
    <View style={{ gap: 12 }}>
      <Text
        accessibilityRole="header"
        style={{ fontSize: 18, fontWeight: "600" }}
      >
        İşletmenin ürünleri
      </Text>
      <TextInput
        accessibilityLabel="Ürün adı, marka, seri, model, renk veya kod"
        placeholder="Ürün, marka, seri, renk veya kod"
        placeholderTextColor={p.muted}
        value={query}
        editable={!busy}
        maxLength={80}
        onChangeText={setQuery}
        style={{
          minHeight: 48,
          padding: 12,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: p.border,
          backgroundColor: p.field,
          color: p.text,
        }}
      />
      <ProductOrders
        key={businessId}
        api={api}
        mode="shop"
        recovery={recovery}
        onCheckoutSettled={onCheckoutSettled}
        businessId={businessId}
        run={run}
        busy={busy}
        catalogView={{
          query,
          reviewed,
          onProducts,
          appointmentProducts,
          appointmentCurrency: currency,
          addToAppointment: add,
        }}
      />
    </View>
  );
}
