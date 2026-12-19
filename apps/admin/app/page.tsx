"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ApiError,
  MvpApiClient,
  type InventoryUnit,
} from "@beauty-platform/types";
import {
  parseSession,
  readBusinesses,
  type Business,
} from "./business-contract";
import { DailyBoard, Glyph } from "./DailyBoard";
import { BusinessConnections } from "./BusinessConnections";
import type { SaleAppointmentEntry, SaleCustomerEntry } from "./BusinessSales";
import { BusinessFinance } from "./BusinessFinance";
import { BusinessCrm } from "./BusinessCrm";
import { BusinessInventory } from "./BusinessInventory";
import { BusinessB2B } from "./BusinessB2B";
import { BusinessAppointments } from "./BusinessAppointments";
import { TicketDesk, TicketOperatorSettings } from "./TicketDesk";
import { BusinessManagement } from "./BusinessManagement";
import { BusinessSchedule } from "./BusinessSchedule";
import { BusinessAssistants } from "./BusinessAssistants";
import { BusinessVerification } from "./BusinessVerification";
import { BusinessConversations } from "./BusinessConversations";
import { MessageModeration } from "./MessageModeration";
import { BusinessGrowth } from "./BusinessGrowth";
import styles from "./business-workspace.module.css";

const workspaceAreas = [
  { id: "today", label: "Bugün", simple: true },
  { id: "appointments", label: "Randevu ve takvim", simple: true },
  { id: "customers", label: "Müşteriler", simple: true },
  { id: "finance", label: "Kasa ve finans", simple: true },
  { id: "management", label: "İşletme yönetimi", simple: false },
  { id: "suppliers", label: "Tedarikçiler ve teklifler", simple: false },
  { id: "growth", label: "Büyüme ve bağlantılar", simple: false },
] as const;

type WorkspaceArea = (typeof workspaceAreas)[number]["id"];
type WorkspaceMode = "simple" | "professional";

function workspaceFor(business: Business | null) {
  return {
    business,
    area: "today" as WorkspaceArea,
    visitedAreas: new Set<WorkspaceArea>(["today"]),
  };
}

function WorkspacePanel({
  id,
  area,
  visitedAreas,
  children,
}: {
  id: WorkspaceArea;
  area: WorkspaceArea;
  visitedAreas: ReadonlySet<WorkspaceArea>;
  children: ReactNode;
}) {
  return (
    <div
      id={`workspace-${id}`}
      hidden={area !== id}
      tabIndex={-1}
      className={styles.toolGroup}
    >
      {visitedAreas.has(id) && children}
    </div>
  );
}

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
  const [workspace, setWorkspace] = useState(() => workspaceFor(null)),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<WorkspaceMode>("simple");
  const [saleEntry, setSaleEntry] = useState<SaleAppointmentEntry>();
  const [retailEntry, setRetailEntry] = useState<SaleCustomerEntry>();
  const [bookingEntry, setBookingEntry] = useState<{
    businessId: string;
    customerId: string;
    revision: number;
  }>();
  const [crmEntry, setCrmEntry] = useState<{
    businessId: string;
    customerId: string;
    revision: number;
  }>();
  const [restock, setRestock] = useState<{
    businessId: string;
    query: string;
    unit: InventoryUnit;
    revision: number;
  }>();
  const { business: selected, area, visitedAreas } = workspace;
  const running = useRef(false);
  const focusDestination = useRef<string | null>(null);
  useEffect(() => {
    if (!focusDestination.current) return;
    const destination = document.getElementById(focusDestination.current);
    destination?.focus({ preventScroll: true });
    destination?.scrollIntoView?.({ block: "start", behavior: "instant" });
    focusDestination.current = null;
  }, [workspace]);

  function selectBusiness(business: Business | null) {
    setSaleEntry(undefined);
    setRetailEntry(undefined);
    setCrmEntry(undefined);
    setBookingEntry(undefined);
    setRestock(undefined);
    setWorkspace(workspaceFor(business));
  }

  function openRestock(query: string, unit: InventoryUnit) {
    if (!selected) return;
    setRestock((prior) => ({
      businessId: selected.id,
      query,
      unit,
      revision: (prior?.revision ?? 0) + 1,
    }));
    visitArea("suppliers", "business-suppliers-heading");
  }
  function visitArea(
    nextArea: WorkspaceArea,
    focusId = `workspace-${nextArea}`,
  ) {
    focusDestination.current = focusId;
    setWorkspace((current) => ({
      ...current,
      area: nextArea,
      visitedAreas: current.visitedAreas.has(nextArea)
        ? current.visitedAreas
        : new Set([...current.visitedAreas, nextArea]),
    }));
  }

  async function loadBusinesses(client: MvpApiClient) {
    const list = await readBusinesses(client);
    setBusinesses(list);
    const onlyBusiness = list.length === 1 ? (list[0] ?? null) : null;
    setWorkspace((current) => {
      const business =
        list.find(({ id }) => id === current.business?.id) ?? onlyBusiness;
      return business?.id === current.business?.id
        ? { ...current, business }
        : workspaceFor(business);
    });
    if (!list.length) setMessage("Yetkili olduğunuz işletme bulunamadı.");
  }

  function chooseMode(nextMode: WorkspaceMode) {
    setMode(nextMode);
    if (
      nextMode === "simple" &&
      !workspaceAreas.some((item) => item.id === area && item.simple)
    )
      visitArea("appointments");
  }
  function clear() {
    api?.clear();
    setUser(null);
    setBusinesses([]);
    selectBusiness(null);
    setPassword("");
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
          ? error.status === 401
            ? "Oturumunuz sona erdi. Yeniden giriş yapın."
            : error.status === 403
              ? "Bu işlem için yetkiniz yok."
              : error.status >= 500
                ? "Sunucuya ulaşılamadı. Ödeme veya stok işlemini tekrarlamadan önce kaydı kontrol edin."
                : error.message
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
                selectBusiness(null);
                setBusinesses([]);
                setUser(null);
                setPassword("");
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
          <TicketDesk key={user.id} api={api} busy={busy} run={run} />
          <div className={styles.businessBar}>
            {businesses.length === 1 && selected ? null : (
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
            )}
            <button
              type="button"
              className={styles.secondaryButton}
              disabled={busy}
              onClick={() => void run(() => loadBusinesses(api))}
            >
              {businesses.length === 1 && selected
                ? "İşletmeyi yenile"
                : "İşletmeleri yenile"}
            </button>
          </div>
          {selected && (
            <div
              className={styles.workbench}
              key={JSON.stringify([
                user.id,
                selected.id,
                selected.canReadFinance,
                selected.canWriteFinance,
                selected.canManageSchedule,
                selected.canManageAppointments,
              ])}
            >
              <aside
                id="business-menu"
                tabIndex={-1}
                className={styles.sidebar}
                aria-label="İşletme araçları"
              >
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
                <nav className={styles.quick} aria-label="Hızlı işlemler">
                  {selected.canManageSchedule && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        visitArea("management", "business-stock-heading")
                      }
                    >
                      <Glyph name="box" /> Stok
                    </button>
                  )}
                  {selected.canManageSchedule && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => visitArea("suppliers", "business-quotes")}
                    >
                      <Glyph name="bag" /> Teklif ve sipariş
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => visitArea("growth", "business-assistants")}
                  >
                    <Glyph name="spark" /> Asistanlar
                  </button>
                </nav>
                <nav className={styles.areas} aria-label="İşletme bölümleri">
                  {workspaceAreas
                    .filter(
                      (item) =>
                        (mode === "professional" || item.simple) &&
                        (item.id !== "finance" || selected.canReadFinance),
                    )
                    .map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        disabled={busy}
                        aria-current={area === item.id ? "true" : undefined}
                        aria-controls={`workspace-${item.id}`}
                        onClick={() => visitArea(item.id)}
                      >
                        <Glyph
                          name={
                            (
                              {
                                today: "home",
                                appointments: "calendar",
                                customers: "people",
                                finance: "wallet",
                                management: "box",
                                suppliers: "bag",
                                growth: "spark",
                              } as const
                            )[item.id]
                          }
                        />{" "}
                        {item.label}
                      </button>
                    ))}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => visitArea("appointments", "business-hours")}
                  >
                    Saatler ve izinler
                  </button>
                  {selected.canReadFinance && (
                    <>
                      {selected.canWriteFinance && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => visitArea("finance", "business-cash")}
                        >
                          Kasa aç / kapat
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => visitArea("finance", "business-close")}
                      >
                        Gün sonu
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          visitArea("finance", "business-earnings")
                        }
                      >
                        Hakedişler
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          visitArea("finance", "business-service-contribution")
                        }
                      >
                        Hizmet katkısı
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          visitArea("finance", "business-expenses")
                        }
                      >
                        Giderler
                      </button>
                    </>
                  )}
                </nav>
              </aside>
              <div className={styles.content}>
                <a className={styles.menuLink} href="#business-menu">
                  <span aria-hidden="true">↑</span> İşletme menüsü
                </a>
                <WorkspacePanel
                  id="today"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  {area === "today" && (
                    <DailyBoard
                      api={api}
                      b={selected}
                      busy={busy}
                      role={user.role}
                      open={visitArea}
                    />
                  )}
                </WorkspacePanel>
                <WorkspacePanel
                  id="appointments"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  <BusinessAppointments
                    bookingEntry={
                      bookingEntry?.businessId === selected.id
                        ? bookingEntry
                        : undefined
                    }
                    onBookingEntryHandled={(revision) =>
                      setBookingEntry((current) =>
                        current?.revision === revision ? undefined : current,
                      )
                    }
                    onRestock={openRestock}
                    onOpenCustomer={(appointment) => {
                      if (
                        appointment.businessId !== selected.id ||
                        !appointment.businessCustomerId
                      )
                        return;
                      setCrmEntry((prior) => ({
                        businessId: selected.id,
                        customerId: appointment.businessCustomerId!,
                        revision: (prior?.revision ?? 0) + 1,
                      }));
                      visitArea("customers");
                    }}
                    onOpenSale={(appointment) => {
                      if (
                        appointment.businessId !== selected.id ||
                        appointment.status !== "COMPLETED"
                      )
                        return;
                      setRetailEntry(undefined);
                      setSaleEntry((previous) => ({
                        appointment,
                        revision: (previous?.revision ?? 0) + 1,
                      }));
                      visitArea("finance", "business-sales-heading");
                    }}
                    canManageOperations={
                      selected.canManageAppointments === true
                    }
                    canManageInventory={selected.canManageInventory === true}
                    canManageSchedule={selected.canManageSchedule === true}
                    canCollect={selected.canWriteFinance === true}
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                  <BusinessSchedule
                    canManage={selected.canManageSchedule === true}
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                </WorkspacePanel>
                <WorkspacePanel
                  id="customers"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  <BusinessCrm
                    onOpenRetail={
                      selected.canWriteFinance === true &&
                      selected.canReadFinance === true
                        ? (customerId, ticketId) => {
                            setSaleEntry(undefined);
                            setRetailEntry((previous) => ({
                              businessId: selected.id,
                              customerId,
                              ticketId,
                              revision: Math.max(
                                Date.now(),
                                (previous?.revision ?? 0) + 1,
                              ),
                            }));
                            visitArea("finance", "business-sales-heading");
                          }
                        : undefined
                    }
                    onStartRetail={
                      selected.canWriteFinance === true &&
                      selected.canReadFinance === true
                        ? (customerId) => {
                            setSaleEntry(undefined);
                            setRetailEntry((previous) => ({
                              businessId: selected.id,
                              customerId,
                              revision: Math.max(
                                Date.now(),
                                (previous?.revision ?? 0) + 1,
                              ),
                            }));
                            visitArea("finance", "business-sales-heading");
                          }
                        : undefined
                    }
                    onStartVisit={
                      selected.canManageAppointments === true
                        ? (customerId) => {
                            setBookingEntry((prior) => ({
                              businessId: selected.id,
                              customerId,
                              revision: Math.max(
                                Date.now(),
                                (prior?.revision ?? 0) + 1,
                              ),
                            }));
                            visitArea("appointments");
                          }
                        : undefined
                    }
                    entry={
                      crmEntry?.businessId === selected.id
                        ? crmEntry
                        : undefined
                    }
                    api={api}
                    businessId={selected.id}
                    canReadInventory={selected.canReadInventory === true}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                </WorkspacePanel>
                <WorkspacePanel
                  id="finance"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  {selected.canReadFinance && (
                    <BusinessFinance
                      writable={selected.canWriteFinance === true}
                      retailEntry={
                        retailEntry?.businessId === selected.id
                          ? retailEntry
                          : undefined
                      }
                      appointmentEntry={
                        saleEntry?.appointment.businessId === selected.id
                          ? saleEntry
                          : undefined
                      }
                      api={api}
                      businessId={selected.id}
                      actorId={user.id}
                      timezone={selected.timezone}
                      busy={busy}
                      run={run}
                    />
                  )}
                </WorkspacePanel>
                <WorkspacePanel
                  id="management"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  {selected.canManageSchedule && (
                    <>
                      {selected.canManageTicketOperators && (
                        <TicketOperatorSettings
                          key={user.id + ":" + selected.id}
                          api={api}
                          businessId={selected.id}
                          busy={busy}
                          run={run}
                        />
                      )}
                      <BusinessManagement
                        api={api}
                        businessId={selected.id}
                        canManageInventory={
                          selected.canManageInventory === true
                        }
                        currency={selected.currency}
                        busy={busy}
                        run={run}
                      />
                      <BusinessInventory
                        key={JSON.stringify([
                          selected.id,
                          user.id,
                          selected.canManageInventory,
                          selected.canWriteFinance,
                          selected.currency,
                        ])}
                        currency={selected.currency}
                        canWriteCost={
                          selected.canManageInventory === true &&
                          selected.canWriteFinance === true
                        }
                        actorId={
                          selected.canManageInventory ? user.id : undefined
                        }
                        onRestock={openRestock}
                        api={api}
                        businessId={selected.id}
                        timezone={selected.timezone}
                        busy={busy}
                        run={run}
                      />
                    </>
                  )}
                  {user.role === "SUPER_ADMIN" && (
                    <MessageModeration
                      api={api}
                      businessId={selected.id}
                      busy={busy}
                      run={run}
                    />
                  )}
                  <BusinessConversations
                    key={JSON.stringify([
                      user.id,
                      selected.id,
                      selected.canReadFinance,
                      selected.canWriteFinance,
                      selected.canManageSchedule,
                      selected.canManageAppointments,
                    ])}
                    api={api}
                    businessId={selected.id}
                    actorId={user.id}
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
                </WorkspacePanel>
                <WorkspacePanel
                  id="suppliers"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  <BusinessB2B
                    key={
                      selected.id +
                      ":" +
                      (restock?.businessId === selected.id
                        ? restock.revision
                        : 0)
                    }
                    restockNeed={
                      restock?.businessId === selected.id ? restock : undefined
                    }
                    api={api}
                    businessId={selected.id}
                    busy={busy}
                    run={run}
                  />
                </WorkspacePanel>
                <WorkspacePanel
                  id="growth"
                  area={area}
                  visitedAreas={visitedAreas}
                >
                  <BusinessGrowth
                    api={api}
                    businessId={selected.id}
                    timezone={selected.timezone}
                    busy={busy}
                    run={run}
                  />
                  <BusinessAssistants
                    onOpen={(destination) =>
                      visitArea(
                        destination === "inventory"
                          ? "management"
                          : destination === "recovery"
                            ? "customers"
                            : destination === "contribution" ||
                                destination === "daily-close"
                              ? "finance"
                              : destination === "acquisition"
                                ? "growth"
                                : destination,
                        destination === "inventory"
                          ? "business-stock-heading"
                          : destination === "finance"
                            ? "business-forecast-heading"
                            : destination === "daily-close"
                              ? "business-close"
                              : destination === "recovery"
                                ? "business-recovery-heading"
                                : destination === "contribution"
                                  ? "business-service-contribution"
                                  : destination === "acquisition"
                                    ? "business-acquisition-heading"
                                    : undefined,
                      )
                    }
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
                </WorkspacePanel>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
