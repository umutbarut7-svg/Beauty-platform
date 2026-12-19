import { useRef, useState, type ReactNode } from "react";
import { Alert, View } from "react-native";
import { randomUUID } from "expo-crypto";
import {
  findPurchaseStockProducts,
  b2bVariantLabel,
  b2bQuoteVariantLabel,
  purchaseQuantity,
  receivePurchase,
  recordAgreedPurchase,
  type B2BQuote,
  type MvpApiClient,
} from "@beauty-platform/types";
import { AppText as Text } from "./ui";

export function PurchaseReceipt({
  api,
  businessId,
  quote,
  run,
  onSaved,
  button,
  field,
}: {
  api: MvpApiClient;
  businessId: string;
  quote: B2BQuote;
  run: (action: () => Promise<void>) => Promise<void>;
  onSaved: (quote: B2BQuote) => void;
  button: (title: string, action: () => Promise<void>) => ReactNode;
  field: (
    label: string,
    value: string,
    change: (value: string) => void,
    maxLength?: number,
  ) => ReactNode;
}) {
  const [query, setQuery] = useState(quote.sku);
  const [products, setProducts] = useState<Awaited<
    ReturnType<typeof findPurchaseStockProducts>
  > | null>(null);
  const [quantity, setQuantity] = useState("");
  const pending = useRef<{ quantity: string; key: string } | null>(null);
  const ordered =
    quote.orderRecordedAt && typeof quote.receivedQuantity === "string";
  const complete =
    ordered &&
    purchaseQuantity(quote.receivedQuantity!) ===
      purchaseQuantity(quote.quantity);
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">Sipariş ve teslimat</Text>
      <Text>{b2bQuoteVariantLabel(quote)}</Text>
      <Text>
        Tedarikçinin belirtmediği bilgileri ve fiziksel ürünü kontrol et.
      </Text>
      {ordered ? (
        <>
          <Text>
            {quote.receivedQuantity} / {quote.quantity} teslim alındı.
          </Text>
          {!complete && (
            <>
              {field("Teslim alınan miktar", quantity, setQuantity, 16)}
              {quantity.trim() &&
                button("Teslimatı stok girişine işle", async () => {
                  const value = quantity.trim().replace(",", ".");
                  if (!pending.current || pending.current.quantity !== value)
                    pending.current = { quantity: value, key: randomUUID() };
                  const next = await receivePurchase(
                    api,
                    businessId,
                    quote,
                    value,
                    pending.current.key,
                  );
                  pending.current = null;
                  onSaved(next);
                })}
            </>
          )}
        </>
      ) : (
        <>
          {field(
            "İşletmemdeki ürün adı veya stok kodu",
            query,
            (value) => {
              setQuery(value);
              setProducts(null);
            },
            120,
          )}
          {button("Teslimatın gireceği ürünü bul", async () => {
            setProducts(
              await findPurchaseStockProducts(
                api,
                businessId,
                quote,
                query.trim(),
              ),
            );
          })}
          {products && !products.length && (
            <Text>
              Bu birim ve belirtilen varyantla eşleşen aktif stok ürünü
              bulunamadı.
            </Text>
          )}
          {products?.map((product) => (
            <View key={product.id}>
              {button(
                product.name + " · " + b2bVariantLabel(product),
                async () => {
                  Alert.alert(
                    "Anlaşılmış siparişi kaydet",
                    "Fiziksel ürünü ve varyantı kontrol ettiysen daha önce anlaştığın siparişi kaydet.",
                    [
                      { text: "Vazgeç", style: "cancel" },
                      {
                        text: "Kaydet",
                        onPress: () =>
                          void run(async () =>
                            onSaved(
                              await recordAgreedPurchase(
                                api,
                                businessId,
                                quote,
                                product.id,
                              ),
                            ),
                          ),
                      },
                    ],
                  );
                },
              )}
            </View>
          ))}
        </>
      )}
    </View>
  );
}
