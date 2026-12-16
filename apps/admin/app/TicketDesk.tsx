"use client";

import { useEffect, useState } from "react";
import { ticketDesk, type MvpApiClient } from "@beauty-platform/types";

type Props = {
  api: MvpApiClient;
  busy: boolean;
  run: (operation: () => Promise<void>) => Promise<void>;
};

export function TicketDesk({ api, busy, run }: Props) {
  const [salons, setSalons] = useState<ticketDesk.Salon[]>([]);
  const [salon, setSalon] = useState<ticketDesk.Salon>();
  const [page, setPage] = useState<ticketDesk.Page>();
  const [pending, confirm] = useState<ticketDesk.Appointment>();
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    void ticketDesk.listSalons(api).then(
      (next) => {
        if (active) setSalons(next);
      },
      () => {
        if (active) setSalons([]);
      },
    );
    return () => {
      active = false;
    };
  }, [api]);
  if (!salons.length) return null;
  async function open(next: ticketDesk.Salon) {
    setMessage("");
    confirm(undefined);
    setPage(undefined);
    setSalon(next);
    setPage(await ticketDesk.listAppointments(api, next.id));
  }
  async function issue() {
    if (!salon || !pending) return;
    await ticketDesk.issue(api, salon.id, pending);
    setPage(
      (current) =>
        current && {
          ...current,
          items: current.items.filter((row) => row.id !== pending.id),
        },
    );
    confirm(undefined);
    setMessage("Adisyon kaydedildi.");
  }

  return (
    <section aria-label="Hizmet adisyonları">
      <h2>Hizmet adisyonu</h2>
      {salons.map((item) => (
        <button
          type="button"
          key={item.id}
          disabled={busy}
          aria-pressed={salon?.id === item.id}
          onClick={() => void run(() => open(item))}
        >
          {item.name}
        </button>
      ))}
      {message && <p role="status">{message}</p>}
      {salon && page && (
        <>
          {!page.items.length && (
            <p>Bu sayfada adisyon bekleyen randevu yok.</p>
          )}
          <ul>
            {page.items.map((row) => (
              <li key={row.id}>
                <p>
                  {row.label} · {ticketDesk.localStart(salon, row)}
                  {row.professional && " · " + row.professional}
                </p>
                {pending?.id === row.id ? (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void run(issue)}
                    >
                      Adisyonu kaydet
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => confirm(undefined)}
                    >
                      Vazgeç
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      confirm(row);
                      setMessage("");
                    }}
                  >
                    Adisyon aç
                  </button>
                )}
              </li>
            ))}
          </ul>
          {page.nextCursor && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  confirm(undefined);
                  setPage(
                    await ticketDesk.listAppointments(
                      api,
                      salon.id,
                      page.nextCursor ?? undefined,
                    ),
                  );
                })
              }
            >
              Daha eski randevular
            </button>
          )}
        </>
      )}
    </section>
  );
}

export function TicketOperatorSettings({
  api,
  businessId,
  busy,
  run,
}: Props & { businessId: string }) {
  const [rows, setRows] =
    useState<Awaited<ReturnType<typeof ticketDesk.listOperators>>>();
  const [email, setEmail] = useState("");
  const load = async () =>
    setRows(await ticketDesk.listOperators(api, businessId));
  return (
    <section aria-label="Adisyon yetkileri">
      <h3>Adisyon yetkileri</h3>
      {!rows ? (
        <button type="button" disabled={busy} onClick={() => void run(load)}>
          Adisyon yetkilerini aç
        </button>
      ) : (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                await ticketDesk.grant(api, businessId, email);
                setEmail("");
                await load();
              });
            }}
          >
            <label>
              Hesap e-postası
              <input
                value={email}
                type="email"
                required
                maxLength={254}
                disabled={busy}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <button disabled={busy}>Adisyon yetkisi ver</button>
          </form>
          <ul>
            {rows.map((row) => (
              <li key={row.id}>
                {row.email}
                <button
                  type="button"
                  disabled={busy}
                  aria-label={row.email + " yetkisini kaldır"}
                  onClick={() =>
                    void run(async () => {
                      await ticketDesk.revoke(api, businessId, row.id);
                      await load();
                    })
                  }
                >
                  Yetkiyi kaldır
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
