"use client";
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
    <button type="button" disabled={busy} onClick={() => void run(fn)}>
      {title}
    </button>
  );
  return (
    <section>
      <h3>WhatsApp gelen kutusu</h3>
      {action("Gelen mesajları getir", refresh)}
      {items === null && (
        <p>WhatsApp gelen kutusu pilotu şu anda kullanılamıyor.</p>
      )}
      {items?.length === 0 && <p>İzinli gelen mesaj bulunamadı.</p>}
      {items?.map((item) => (
        <article key={item.id}>
          <p>
            <time dateTime={item.receivedAt}>
              {new Date(item.receivedAt).toLocaleString("tr-TR")}
            </time>{" "}
            · Müşteri {item.customerId}
          </p>
          <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {item.body}
          </p>
        </article>
      ))}
    </section>
  );
}
