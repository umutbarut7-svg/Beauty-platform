"use client";
import { useEffect, useState } from "react";
import {
  readWorkspaceDay,
  type WorkspaceDay,
  type MvpApiClient,
} from "@beauty-platform/types";
import type { Business } from "./business-contract";
const paths = {
  calendar: "M4 5h16v16H4z M8 3v4m8-4v4M4 10h16M8 14h3m2 3h3",
  box: "M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M7.5 4.5l9 5",
  bag: "M4 8h16l1 13H3z M8 10V6a4 4 0 018 0v4",
  wallet:
    "M20 7H5a2 2 0 010-4h12v4M3 5v14a2 2 0 002 2h15V7M21 11h-6a3 3 0 000 6h6zM15 14h.3",
  spark: "M10 3Q10 12 2 13Q10 14 10 22Q11 14 19 13Q11 12 10 3M19 2v6M16 5h6",
  clock: "M21 12a9 9 0 11-9-9M12 7v5l4 2M16 3l5 5m0-5v5h-5",
  people:
    "M15 21v-2a6 6 0 00-12 0v2M13 7a4 4 0 11-8 0 4 4 0 018 0M17 4q6 3 0 7m0 3q5 1 4 7",
  home: "M3 10l9-7 9 7v11h-6v-7H9v7H3z",
};
export function Glyph({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Bars({
  title,
  rows,
}: {
  title: string;
  rows: { label: string; value: string; display?: string }[];
}) {
  const max = rows.reduce(
    (m, x) => (BigInt(x.value) > m ? BigInt(x.value) : m),
    1n,
  );
  return (
    <figure className="oz-bars">
      <figcaption>{title}</figcaption>
      {rows.map((x, i) => (
        <div key={i}>
          <div>
            <span>{x.label}</span>
            <b>{x.display ?? x.value}</b>
          </div>
          <div className="oz-track">
            <i
              style={{
                width: Number((BigInt(x.value) * 10000n) / max) / 100 + "%",
              }}
            />
          </div>
        </div>
      ))}
    </figure>
  );
}
export function DailyBoard({
  api,
  b,
  role,
  open,
  busy,
}: {
  api: MvpApiClient;
  b: Business;
  role: string;
  busy: boolean;
  open: (
    to: "finance" | "appointments" | "management" | "growth" | "suppliers",
    focus?: string,
  ) => void;
}) {
  const [day, setDay] = useState<WorkspaceDay>(),
    [failed, setFailed] = useState(false),
    [revision, setRevision] = useState(0);
  const [failedCover, setFailedCover] = useState<string>();
  useEffect(() => {
    let live = true;
    void readWorkspaceDay(api, b, role).then(
      (x) => {
        if (live) setDay(x);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [api, b, role, revision]);
  const retry = (
    <button
      disabled={busy}
      onClick={() => {
        setDay(undefined);
        setFailed(false);
        setRevision((x) => x + 1);
      }}
    >
      Özeti yenile
    </button>
  );
  if (!day)
    return failed ? (
      <div role="alert">Gün özeti alınamadı. {retry}</div>
    ) : (
      <p role="status">Günün hazırlanıyor…</p>
    );
  return (
    <div className="oz-board">
      <div className="oz-business-identity">
        {b.cover && b.cover !== failedCover ? (
          <img
            src={b.cover}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setFailedCover(b.cover)}
          />
        ) : (
          <div className="oz-identity-icon">
            <Glyph name="home" />
          </div>
        )}
        <div>
          <h2>{b.name}</h2>
          {b.place && <p>{b.place}</p>}
          <small>
            {b.isVerified ? "Doğrulanmış işletme" : "Doğrulama bekleniyor"}
          </small>
        </div>
      </div>
      <div className="oz-head">
        <div>
          <small>{day.date}</small>
          <h2>Bugün</h2>
        </div>
        {retry}
      </div>
      <div className="oz-metrics">
        {day.money && (
          <button
            disabled={busy}
            className="oz-feature"
            onClick={() => open("finance")}
          >
            <span>
              <Glyph name="wallet" />
              Günlük tahsilat
            </span>
            {day.money.totals.length ? (
              day.money.totals.map((t) => (
                <span className="oz-amount" key={t.gross}>
                  <strong>{t.gross}</strong>İade sonrası {t.net}
                </span>
              ))
            ) : (
              <strong>Tahsilat yok</strong>
            )}
          </button>
        )}
        {day.money && (
          <button
            disabled={busy}
            onClick={() =>
              open(
                "finance",
                b.canWriteFinance ? "business-cash" : "business-close",
              )
            }
          >
            <span>
              <Glyph name="wallet" />
              Kasa
            </span>
            <strong className="oz-cash-state" data-open={day.money.open}>
              {day.money.open ? "Açık" : "Kapalı"}
            </strong>
            {b.canWriteFinance ? "Hareketleri gör" : "Gün sonunu gör"}
          </button>
        )}
        {day.calendar && (
          <button disabled={busy} onClick={() => open("appointments")}>
            <span>
              <Glyph name="calendar" /> Randevular
            </span>
            <strong>
              {day.calendar.counts.all}
              {day.calendar.more ? "+" : ""}
            </strong>
            {day.calendar.remaining}
            {day.calendar.more ? "+" : ""} gün içinde kalan
          </button>
        )}
        {day.capacity !== undefined && (
          <button
            disabled={busy}
            onClick={() => open("appointments", "business-hours")}
          >
            <span>
              <Glyph name="clock" />
              Doluluk
            </span>
            {day.capacity === null ? (
              <strong>Mesai yok</strong>
            ) : (
              <span className="oz-capacity">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 52 52"
                  width="52"
                  height="52"
                  fill="none"
                  strokeWidth="4"
                >
                  <circle cx="26" cy="26" r="21" stroke="var(--border)" />
                  <circle
                    cx="26"
                    cy="26"
                    r="21"
                    stroke="var(--accent)"
                    pathLength="100"
                    strokeDasharray={
                      Math.max(0, Math.min(100, day.capacity)) + " 100"
                    }
                    transform="rotate(-90 26 26)"
                  />
                </svg>
                <strong>%{day.capacity}</strong>
              </span>
            )}
            İzinler hariç mesai
          </button>
        )}
        {day.stock && (
          <button
            disabled={busy}
            onClick={() => open("management", "business-stock-heading")}
          >
            <span>
              <Glyph name="box" />
              Kritik stok
            </span>
            <strong>{day.stock.count} ürün</strong>
            {day.stock.names || "Stokları incele"}
          </button>
        )}
      </div>
      <nav className="oz-actions" aria-label="Günün kısayolları">
        <button disabled={busy} onClick={() => open("appointments")}>
          <Glyph name="clock" />
          Takvim
        </button>
        {day.money && (
          <button
            disabled={busy}
            onClick={() => open("finance", "business-earnings")}
          >
            <Glyph name="people" />
            Hakedişler
          </button>
        )}
        {b.canManageSchedule && (
          <>
            <button
              disabled={busy}
              onClick={() => open("management", "business-stock-heading")}
            >
              <Glyph name="box" />
              Stok
            </button>
            <button
              disabled={busy}
              onClick={() => open("suppliers", "business-suppliers-heading")}
            >
              <Glyph name="bag" />
              B2B
            </button>
          </>
        )}
        {day.tip !== undefined && (
          <button
            disabled={busy}
            onClick={() => open("growth", "business-assistants")}
          >
            <Glyph name="spark" />
            Asistan
          </button>
        )}
      </nav>
      <div className="oz-pair">
        {day.calendar && (
          <article>
            <h3>
              <Glyph name="calendar" />
              Sıradaki randevular
            </h3>
            {day.calendar.items.map((v) => (
              <div key={v.id} className="oz-visit">
                <time>{v.time}</time>
                <div>
                  <b>{v.customer || v.name}</b>
                  {(v.customer || v.staff) && (
                    <span>
                      {[v.customer ? v.name : null, v.staff]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                </div>
              </div>
            ))}
            {day.calendar.more ? (
              <p>İlk 50 kayıt gösteriliyor. Devamı takvimde.</p>
            ) : (
              !day.calendar.items.length && (
                <p>Bugün için bekleyen randevu yok.</p>
              )
            )}
            <button disabled={busy} onClick={() => open("appointments")}>
              Takvime git →
            </button>
          </article>
        )}
        {day.tip !== undefined && (
          <article className="oz-advice">
            <h3>
              <Glyph name="spark" />
              İşletme asistanı
            </h3>
            {day.tip ? (
              <>
                <p>{day.tip.text}</p>
                <small>{day.tip.date} tarihli öneri</small>
              </>
            ) : (
              <p>
                {day.stock?.names
                  ? "Stok eşiğine gelen ürünler için tedarik seçeneklerini inceleyebilirsin."
                  : "Bugün hangi konuya odaklanmak istersin?"}
              </p>
            )}
            <button
              disabled={busy}
              onClick={() => open("growth", "business-assistants")}
            >
              Asistana sor →
            </button>
          </article>
        )}
      </div>
      {day.errors.length > 0 && (
        <p role="alert">Güncellenemeyen bilgiler · {day.errors.join(", ")}</p>
      )}
    </div>
  );
}

// Scoped to one mounted workspace. Defer one microtask so StrictMode cleanup
// cancels the provisional mount before it starts a request.
export function useFirstRead(load: () => Promise<void>) {
  const [initial] = useState(() => load);
  const [state, setState] = useState<"reading" | "done" | "failed">("reading");
  useEffect(() => {
    let live = true;
    void Promise.resolve().then(async () => {
      if (!live) return;
      try {
        await initial();
        if (live) setState("done");
      } catch {
        if (live) setState("failed");
      }
    });
    return () => {
      live = false;
    };
  }, [initial]);
  return state;
}
export function localDay(day: string) {
  return new Date(day + "T12:00:00Z").toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
