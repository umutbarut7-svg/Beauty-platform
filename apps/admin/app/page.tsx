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
import styles from "./business-workspace.module.css";

const workspaceAreas = [
  { id: "appointments", label: "Randevu ve takvim", simple: true },
  { id: "customers", label: "Müşteriler", simple: true },
  { id: "finance", label: "Kasa ve finans", simple: true },
  { id: "management", label: "İşletme yönetimi", simple: false },
  { id: "growth", label: "Büyüme ve bağlantılar", simple: false },
] as const;

type WorkspaceArea = (typeof workspaceAreas)[number]["id"];
type WorkspaceMode = "simple" | "professional";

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
  const [mode, setMode] = useState<WorkspaceMode>("simple");
  const [area, setArea] = useState<WorkspaceArea>("appointments");
  const running = useRef(false);

  function selectBusiness(business: Business | null) {
    setSelected(business);
    setArea("appointments");
  }

  async function loadBusinesses(client: MvpApiClient) {
    const list = await readBusinesses(client);
    setBusinesses(list);
    const onlyBusiness = list.length === 1 ? (list[0] ?? null) : null;
    setSelected((current) =>
      current
        ? (list.find(({ id }) => id === current.id) ?? onlyBusiness)
        : onlyBusiness,
    );
    if (!list.length) setMessage("Yetkili olduğunuz işletme bulunamadı.");
  }

  function chooseMode(nextMode: WorkspaceMode) {
    setMode(nextMode);
    if (
      nextMode === "simple" &&
      !workspaceAreas.some((item) => item.id === area && item.simple)
    )
      setArea("appointments");
  }
  function clear() {
    api?.clear();
    setUser(null);
    setBusinesses([]);
    setSelected(null);
    setPassword("");
    setArea("appointments");
    setMode("simple");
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
    <main className={styles.workspace}>
      <header className={styles.masthead}>
        <div className={styles.identity}>
          <div className="brand" role="img" aria-label="ORZELL">
            <span className="brand-emblem" aria-hidden="true" />
            <span className="brand-letters" aria-hidden="true">
              RZELL
            </span>
          </div>
          <div>
            <h1>{selected?.name ?? "İşletme paneli"}</h1>
            {selected && (
              <p className={styles.meta}>
                {selected.currency} · {selected.timezone} ·{" "}
                {selected.isVerified
                  ? "İşletme doğrulanmış"
                  : "Doğrulama bekliyor"}
              </p>
            )}
          </div>
        </div>
        {api && user && (
          <button
            type="button"
            className={styles.secondaryButton}
            disabled={busy}
            onClick={() =>
              void run(async () => {
                setSelected(null);
                setBusinesses([]);
                setUser(null);
                setPassword("");
                setArea("appointments");
                setMode("simple");
                await api.logout();
              })
            }
          >
            Çıkış yap
          </button>
        )}
      </header>
      {!api && (
        <p role="alert">API adresi yapılandırılmadı. Giriş devre dışı.</p>
      )}
      {busy && <p role="status">Yükleniyor…</p>}
      {message && <p role="alert">{message}</p>}
      {api && !user && (
        <form
          className={styles.signIn}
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
              await loadBusinesses(api);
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
          <div className={styles.businessBar}>
            <label>
              İşletme
              <select
                value={selected?.id ?? ""}
                disabled={busy || !businesses.length}
                onChange={(event) =>
                  selectBusiness(
                    businesses.find(({ id }) => id === event.target.value) ??
                      null,
                  )
                }
              >
                <option value="">İşletme seçin</option>
                {businesses.map((business) => (
                  <option key={business.id} value={business.id}>
                    {business.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => void run(() => loadBusinesses(api))}
            >
              İşletmeleri yenile
            </button>
          </div>
          {selected && (
            <div
              className={styles.workbench}
              key={JSON.stringify([user.id, selected.id])}
            >
              <aside className={styles.sidebar} aria-label="İşletme araçları">
                <fieldset className={styles.modes} disabled={busy}>
                  <legend>Panel görünümü</legend>
                  <label>
                    <input
                      type="radio"
                      name="workspace-mode"
                      checked={mode === "simple"}
                      onChange={() => chooseMode("simple")}
                    />
                    <span>Sade</span>
                  </label>
                  <label>
                    <input
                      type="radio"
                      name="workspace-mode"
                      checked={mode === "professional"}
                      onChange={() => chooseMode("professional")}
                    />
                    <span>Profesyonel</span>
                  </label>
                </fieldset>
                <nav className={styles.areas} aria-label="İşletme bölümleri">
                  {workspaceAreas
                    .filter((item) => mode === "professional" || item.simple)
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        aria-current={area === item.id ? "true" : undefined}
                        aria-controls={`workspace-${item.id}`}
                        onClick={() => setArea(item.id)}
                      >
                        {item.label}
                      </button>
                    ))}
                </nav>
              </aside>
              <div className={styles.content}>
                <div
                  id="workspace-appointments"
                  hidden={area !== "appointments"}
                  className={styles.toolGroup}
                >
                  <BusinessAppointments
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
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
                </div>
                <div
                  id="workspace-customers"
                  hidden={area !== "customers"}
                  className={styles.toolGroup}
                >
                  <BusinessCrm
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                </div>
                <div
                  id="workspace-finance"
                  hidden={area !== "finance"}
                  className={styles.toolGroup}
                >
                  <BusinessFinance
                    api={api}
                    businessId={selected.id}
                    actorId={user.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                </div>
                <div
                  id="workspace-management"
                  hidden={area !== "management"}
                  className={styles.toolGroup}
                >
                  <BusinessManagement
                    api={api}
                    businessId={selected.id}
                    currency={selected.currency}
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
                  <BusinessB2B
                    api={api}
                    businessId={selected.id}
                    busy={busy}
                    run={run}
                  />
                  <BusinessVerification
                    api={api}
                    businessId={selected.id}
                    role={user.role}
                    busy={busy}
                    run={run}
                  />
                </div>
                <div
                  id="workspace-growth"
                  hidden={area !== "growth"}
                  className={styles.toolGroup}
                >
                  <BusinessGrowth
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                  <BusinessAssistants
                    api={api}
                    businessId={selected.id}
                    role={user.role}
                    busy={busy}
                    run={run}
                  />
                  <BusinessConnections
                    api={api}
                    businessId={selected.id}
                    busy={busy}
                    run={run}
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
