"use client";
import { useRef, useState } from "react";
import { ApiError, MvpApiClient } from "@beauty-platform/types";
import {
  parseSession,
  readBusinesses,
  type Business,
} from "./business-contract";
import { BusinessConnections } from "./BusinessConnections";
import { BusinessFinance } from "./BusinessFinance";
import { BusinessCrm } from "./BusinessCrm";
import { BusinessInventory } from "./BusinessInventory";
import { BusinessB2B } from "./BusinessB2B";
import { BusinessAppointments } from "./BusinessAppointments";
import { BusinessManagement } from "./BusinessManagement";
import { BusinessSchedule } from "./BusinessSchedule";
import { BusinessAssistants } from "./BusinessAssistants";
import { BusinessVerification } from "./BusinessVerification";
import { BusinessGrowth } from "./BusinessGrowth";
function configuredApi() {
  const url =
    process.env.NEXT_PUBLIC_API_URL ??
    (process.env.NODE_ENV === "development" ? "http://localhost:3001" : null);
  if (!url) return null;
  try {
    return new MvpApiClient(url);
  } catch {
    return null;
  }
}
export default function HomePage() {
  const [api] = useState(configuredApi),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState("");
  const [user, setUser] = useState<ReturnType<typeof parseSession> | null>(
      null,
    ),
    [businesses, setBusinesses] = useState<Business[]>([]);
  const [selected, setSelected] = useState<Business | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const running = useRef(false);
  function clear() {
    api?.clear();
    setUser(null);
    setBusinesses([]);
    setSelected(null);
    setPassword("");
  }
  async function run(action: () => Promise<void>) {
    if (running.current || !api) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) clear();
      setMessage(
        error instanceof ApiError
          ? error.message
          : "Kayıt doğrulanamadı. Bilgileri yenileyin.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return (
    <main>
      <div className="brand" role="img" aria-label="ORZELL">
        <span className="brand-emblem" aria-hidden="true" />
        <span className="brand-letters" aria-hidden="true">
          RZELL
        </span>
      </div>
      <p className="eyebrow">ORZELL · İŞLETME YÖNETİMİ</p>
      <h1>İşletme paneli</h1>
      {!api && (
        <p role="alert">API adresi yapılandırılmadı. Giriş devre dışı.</p>
      )}
      {busy && <p role="status">Yükleniyor…</p>}
      {message && <p role="alert">{message}</p>}
      {api && !user && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              clear();
              try {
                const session = parseSession(
                  await api.signIn("login", email, password),
                );
                setUser(session);
              } catch (error) {
                clear();
                throw error;
              } finally {
                setPassword("");
              }
            });
          }}
        >
          <label>
            E-posta
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              disabled={busy}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Parola
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              disabled={busy}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button disabled={busy}>Giriş yap</button>
        </form>
      )}
      {api && user && (
        <>
          <nav>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setSelected(null);
                  setBusinesses([]);
                  const list = await readBusinesses(api);
                  setBusinesses(list);
                  if (!list.length)
                    setMessage("Yetkili olduğunuz işletme bulunamadı.");
                })
              }
            >
              İşletmeleri yükle
            </button>
            <button
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  setSelected(null);
                  setBusinesses([]);
                  setUser(null);
                  setPassword("");
                  await api.logout();
                })
              }
            >
              Çıkış yap
            </button>
          </nav>
          <section aria-label="İşletme seçimi">
            <h2>İşletmeler</h2>
            {user.role === "SUPER_ADMIN" && (
              <p>
                Platform yöneticisi görünümü. İşletme bazındaki okumalar
                sunucuda yetkilendirilir.
              </p>
            )}
            {businesses.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={selected?.id === b.id}
                disabled={busy}
                onClick={() => {
                  if (!running.current) setSelected(b);
                }}
              >
                {b.name}
              </button>
            ))}
          </section>
          {selected && (
            <>
              <h2>{selected.name}</h2>
              <p>
                {selected.currency} · {selected.timezone} ·{" "}
                {selected.isVerified
                  ? "İşletme doğrulanmış"
                  : "Doğrulama bekliyor"}
              </p>
              <p>
                Kasa, adisyon ve tahsilat kayıtları sunucu kurtarma kaydıyla
                yapılır. İade kayıtları da aynı kurtarma altyapısını kullanır.
                Personel komisyonu, prim ve ödeme kayıtları da aynı sunucu
                kurtarma akışını kullanır. Bankaya ödeme talimatı gönderilmez.
              </p>
              <BusinessConnections
                key={JSON.stringify([user.id, selected.id, "connections"])}
                api={api}
                businessId={selected.id}
                busy={busy}
                run={run}
              />
              <div
                className="finance-grid"
                key={JSON.stringify([user.id, selected.id, "operations"])}
              >
                <div id="one-bookings">
                  <BusinessAppointments
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                </div>
                <BusinessManagement
                  api={api}
                  businessId={selected.id}
                  currency={selected.currency}
                  busy={busy}
                  run={run}
                />
                <BusinessSchedule
                  api={api}
                  businessId={selected.id}
                  timezone={selected.timezone}
                  busy={busy}
                  run={run}
                />
                <div id="one-assistant">
                  <BusinessAssistants
                    api={api}
                    businessId={selected.id}
                    role={user.role}
                    busy={busy}
                    run={run}
                  />
                </div>
                <BusinessVerification
                  api={api}
                  businessId={selected.id}
                  role={user.role}
                  busy={busy}
                  run={run}
                />
                <div id="one-growth">
                  <BusinessGrowth
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                </div>
                <BusinessCrm
                  api={api}
                  businessId={selected.id}
                  timezone={selected.timezone}
                  busy={busy}
                  run={run}
                />
                <BusinessInventory
                  api={api}
                  businessId={selected.id}
                  timezone={selected.timezone}
                  busy={busy}
                  run={run}
                />
                <div id="one-b2b">
                  <BusinessB2B
                    api={api}
                    businessId={selected.id}
                    busy={busy}
                    run={run}
                  />
                </div>
              </div>
              <div id="one-finance">
                <BusinessFinance
                  key={JSON.stringify([user.id, selected.id])}
                  api={api}
                  businessId={selected.id}
                  actorId={user.id}
                  timezone={selected.timezone}
                  busy={busy}
                  run={run}
                />
              </div>
            </>
          )}
        </>
      )}
    </main>
  );
}
