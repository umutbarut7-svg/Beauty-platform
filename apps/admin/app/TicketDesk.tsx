"use client";

import { useEffect, useState } from "react";
import { ticketDesk, type MvpApiClient } from "@beauty-platform/types";
import { AppointmentMaterials } from "./AppointmentMaterials";
import {
  attemptOperatorTicket,
  applyOperatorPermission,
  type OperatorPermissionChange,
  readOperatorTicketProof,
  type UncertainTicket,
} from "./ticket-desk-contract";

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
  const [draftBlocked, setDraftBlocked] = useState(false);
  const [uncertain, setUncertain] = useState<UncertainTicket>();
  const [receipts, setReceipts] =
    useState<Awaited<ReturnType<typeof ticketDesk.readIssued>>>();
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
    if (draftBlocked || uncertain) return;
    setReceipts(undefined);
    setMessage("");
    confirm(undefined);
    setPage(undefined);
    setSalon(next);
    setPage(await ticketDesk.listAppointments(api, next.id));
  }
  async function check(next: ticketDesk.Salon, target?: string) {
    if (
      draftBlocked ||
      (uncertain &&
        (uncertain.businessId !== next.id ||
          uncertain.appointmentId !== target))
    )
      return;
    setSalon(next);
    setPage(undefined);
    confirm(undefined);
    setReceipts(undefined);
    setMessage("");
    try {
      const proof = await readOperatorTicketProof(
        api,
        next.id,
        target,
        uncertain,
      );
      setReceipts(proof);
      if (target && proof.length) {
        setUncertain(undefined);
        setMessage("Adisyon kaydı doğrulandı.");
      } else if (!proof.length)
        setMessage(
          target
            ? "Kayıt doğrulanamadı. Yeniden kaydetmeden önce işletme sahibiyle kontrol edin."
            : "Bu yetki dönemine ait adisyon kaydı bulunamadı.",
        );
    } catch (error) {
      setMessage("Adisyon sonucu okunamadı. Kayıt isteği tekrarlanmadı.");
      throw error;
    }
  }
  async function issue() {
    if (!salon || !pending || draftBlocked || uncertain) return;
    const result = await attemptOperatorTicket(api, salon.id, pending);
    if (result.status === "UNCERTAIN") {
      setUncertain(result.scope);
      confirm(undefined);
      setPage(undefined);
      setReceipts(undefined);
      setMessage(
        "Sonuç kesinleşmedi. Yeniden adisyon açmadan kaydı doğrulayın.",
      );
      throw result.error;
    }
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
        <div key={item.id}>
          <button
            type="button"
            disabled={busy || draftBlocked || !!uncertain}
            aria-pressed={salon?.id === item.id}
            onClick={() => void run(() => open(item))}
          >
            {item.name}
          </button>
          <button
            type="button"
            disabled={busy || draftBlocked || !!uncertain}
            aria-label={item.name + " · Son adisyonlarım"}
            onClick={() => void run(() => check(item))}
          >
            Son adisyonlarım
          </button>
        </div>
      ))}
      {draftBlocked && (
        <p role="alert">
          Başka randevuya geçmeden sarf listesini tamamlayın veya taslaktan
          vazgeçin.
        </p>
      )}
      {uncertain && salon && uncertain.businessId === salon.id && (
        <>
          <p>Randevu · {uncertain.appointmentId}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void run(() => check(salon, uncertain.appointmentId))
            }
          >
            Adisyon sonucunu doğrula
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (
                !window.confirm(
                  "Kayıt kesinleşmedi. Yeni adisyon açmadan önce işletme sahibiyle kontrol etmeyi kabul ediyor musunuz?",
                )
              )
                return;
              setUncertain(undefined);
              setMessage(
                "Kayıt henüz doğrulanmadı. Yeni işlemden önce son adisyonlarınızı kontrol edin.",
              );
            }}
          >
            Doğrulamayı kapat
          </button>
        </>
      )}
      {salon && receipts && receipts.length > 0 && (
        <div>
          <h3>{salon.name} · Son adisyonlarım</h3>
          {receipts.map((row) => (
            <p key={row.ticketId}>
              {new Date(row.createdAt).toLocaleString("tr-TR", {
                timeZone: salon.timezone,
              })}{" "}
              · Randevu {row.appointmentId} · Adisyon {row.ticketId}
            </p>
          ))}
        </div>
      )}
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
                    <AppointmentMaterials
                      key={salon.id + ":" + row.id}
                      api={api}
                      businessId={salon.id}
                      appointmentId={row.id}
                      operator
                      onDraftChange={setDraftBlocked}
                      busy={busy}
                      run={run}
                    />
                    <p>
                      Ürün kullandıysanız adisyonu kaydetmeden önce sarf
                      listesini onaylayın.
                    </p>
                    <button
                      type="button"
                      disabled={busy || draftBlocked}
                      onClick={() => void run(issue)}
                    >
                      Adisyonu kaydet
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        if (
                          !draftBlocked ||
                          window.confirm(
                            "Sarf taslağı henüz tamamlanmadı. İşlem sonucunu kontrol etmeden yeni adisyon kaydetmeyin. Taslaktan çıkılsın mı?",
                          )
                        )
                          confirm(undefined);
                      }}
                    >
                      Vazgeç
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={busy || draftBlocked}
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
              disabled={busy || draftBlocked}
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
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState<OperatorPermissionChange>();
  const load = async () => {
    const next = await ticketDesk.listOperators(api, businessId);
    setRows(next);
    return next;
  };
  async function apply(change: OperatorPermissionChange) {
    setRows(undefined);
    setReview(undefined);
    setEmail("");
    setNotice(
      "İşlem sonucu doğrulanamadı. Yeniden işlem yapmadan önce yetkileri kontrol edin.",
    );
    try {
      await applyOperatorPermission(api, businessId, change);
    } catch (error) {
      try {
        await load();
      } catch {
        throw error;
      }
      setNotice("İşlem onayı alınamadı. Güncel yetkileri kontrol edin.");
      throw error;
    }
    const latest = await load();
    const matches =
      change.kind === "grant"
        ? latest.some((row) => row.email.trim().toLowerCase() === change.email)
        : !latest.some((row) => row.id === change.id);
    setNotice(
      matches
        ? change.kind === "grant"
          ? "Adisyon yetkisi doğrulandı."
          : "Yetkinin kaldırıldığı doğrulandı."
        : "Yetkiler değişti. Güncel listeyi kontrol edin.",
    );
  }
  return (
    <section aria-label="Adisyon yetkileri">
      <h3>Adisyon yetkileri</h3>
      {notice && <p role="status">{notice}</p>}
      {review ? (
        <>
          <p>{review.email}</p>
          <p>
            {review.kind === "grant"
              ? "Bu hesaba adisyon ve sarf girişi yetkisi verilecek. Bu yetki müşteri kartı, maliyet, kasa ve finans erişimi sağlamaz."
              : "Bu hesabın adisyon ve sarf erişimi kaldırılacak."}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void run(() => apply(review))}
          >
            {review.kind === "grant"
              ? "Yetki vermeyi onayla"
              : "Yetkiyi kaldırmayı onayla"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setReview(undefined)}
          >
            Vazgeç
          </button>
        </>
      ) : !rows ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              await load();
            })
          }
        >
          Adisyon yetkilerini aç
        </button>
      ) : (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const normalized = email.trim().toLowerCase();
              if (normalized) setReview({ kind: "grant", email: normalized });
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
                  disabled={busy || !row.grantedAt}
                  aria-label={row.email + " yetkisini kaldır"}
                  onClick={() => setReview({ kind: "revoke", ...row })}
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
