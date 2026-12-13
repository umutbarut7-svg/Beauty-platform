"use client";

import { useState } from "react";
import {
  markCustomerNotificationRead,
  readCustomerNotifications,
  type CustomerNotificationPage,
  type MvpApiClient,
} from "@beauty-platform/types";

export function CustomerNotifications({
  api,
  busy,
  run,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const [page, setPage] = useState<CustomerNotificationPage | null>(null);

  async function load(after?: string) {
    const next = await readCustomerNotifications(api, after);
    setPage((previous) =>
      after && previous
        ? { ...next, items: [...previous.items, ...next.items] }
        : next,
    );
  }

  return (
    <section id="bildirimler" tabIndex={-1} aria-label="Bildirimler">
      <h2>Bildirimler</h2>
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(() => load())}
      >
        {page ? "Bildirimleri yenile" : "Bildirimleri göster"}
      </button>
      {page && (
        <>
          <p aria-live="polite">Okunmamış bildirim: {page.unreadCount}</p>
          {page.items.length === 0 && <p>Henüz bildirim yok.</p>}
          {page.items.map((item) => (
            <article key={item.id}>
              <h3>{item.subject || item.business.name}</h3>
              <p>{item.body}</p>
              <p>
                {item.business.name} ·{" "}
                <time dateTime={item.createdAt}>
                  {new Date(item.createdAt).toLocaleString("tr-TR")}
                </time>
              </p>
              {!item.readAt && (
                <button
                  type="button"
                  aria-label={`${item.subject || item.business.name} bildirimini okundu işaretle`}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await markCustomerNotificationRead(api, item.id);
                      setPage((current) =>
                        current
                          ? {
                              ...current,
                              unreadCount: Math.max(0, current.unreadCount - 1),
                              items: current.items.map((notice) =>
                                notice.id === item.id
                                  ? {
                                      ...notice,
                                      readAt: new Date().toISOString(),
                                    }
                                  : notice,
                              ),
                            }
                          : current,
                      );
                    })
                  }
                >
                  Okundu işaretle
                </button>
              )}
            </article>
          ))}
          {page.nextCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => load(page.nextCursor ?? undefined))}
            >
              Daha eski bildirimler
            </button>
          )}
        </>
      )}
    </section>
  );
}
