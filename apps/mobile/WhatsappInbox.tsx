import { ActionButton } from "./ActionButton";
import { View } from "react-native";
import { AppText as Text } from "./ui";
import { useState } from "react";
import {
  whatsappInbox as whatsapp,
  type MvpApiClient,
} from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  businessId: string;
  busy: boolean;
  run: (task: () => Promise<void>) => Promise<void>;
};
export function WhatsappInbox({ api, businessId, busy, run }: Props) {
  const [items, setItems] = useState<whatsapp.InboxMessage[] | null>();
  async function refresh() {
    setItems(undefined);
    setItems(await whatsapp.readInbox(api, businessId));
  }
  const action = (title: string, fn: () => Promise<void>) => (
    <ActionButton title={title} disabled={busy} onPress={() => void run(fn)} />
  );
  return (
    <View style={{ gap: 8 }}>
      <Text accessibilityRole="header">WhatsApp gelen kutusu</Text>
      {action("Gelen mesajları getir", refresh)}
      {items === null && (
        <Text>WhatsApp gelen kutusu pilotu şu anda kullanılamıyor.</Text>
      )}
      {items?.length === 0 && <Text>İzinli gelen mesaj bulunamadı.</Text>}
      {items?.map((item) => (
        <View key={item.id} style={{ gap: 4 }}>
          <Text>
            {new Date(item.receivedAt).toLocaleString("tr-TR")} · Müşteri{" "}
            {item.customerId}
          </Text>
          <Text selectable>{item.body}</Text>
        </View>
      ))}
    </View>
  );
}
