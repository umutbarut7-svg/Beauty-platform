"use client";

import { useState } from "react";
import {
  markCustomerNotificationRead,
  readCustomerRewards,
  rewardLabel,
  formatMinorUnits,
  readVisibleNotifications,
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

  const [rewards, setRewards] =
    useState<Awaited<ReturnType<typeof readCustomerRewards>>>();
  const count = Math.min(20, page?.items.filter((x) => !x.readAt).length ?? 0);
  async function history(more: boolean) {
    if (!more) setRewards(undefined);
    setRewards(await readCustomerRewards(api, more ? rewards : undefined));
  }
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
          {count > 1 && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  setPage(await readVisibleNotifications(api, page)),
                )
              }
            >
              İlk {count} bildirimi okundu işaretle
            </button>
          )}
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
      <h3>Davet ödüllerim</h3>
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(() => history(false))}
      >
        {rewards ? "Ödülleri yenile" : "Ödülleri göster"}
      </button>
      {rewards && (
        <>
          <p>Bu kayıtlar ödeme sırasında kullanılamaz.</p>
          {!rewards.items.length && <p>Henüz kayıtlı ödül yok.</p>}
          {rewards.items.map((r) => (
            <article key={r.id}>
              <h4>
                {r.businessName} · {rewardLabel(r)}
              </h4>
              {r.creditStatus === "RECORDED" && (
                <strong>
                  {formatMinorUnits(r.eligibleRemainderMinor, r.currency)}
                </strong>
              )}
              <p>
                {new Date(r.createdAt).toLocaleDateString("tr-TR")}
                {r.expiresAt && r.creditStatus === "RECORDED"
                  ? " · Son gün " +
                    new Date(r.expiresAt).toLocaleString("tr-TR")
                  : ""}
              </p>
            </article>
          ))}
          {rewards.nextCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => history(true))}
            >
              Önceki ödüller
            </button>
          )}
        </>
      )}{" "}
    </section>
  );
}
