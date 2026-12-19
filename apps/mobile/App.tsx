import { connectMobile } from "./mobile-connection";
import { publicPolicyLinks } from "./public-policy-links";
import { visitTime, visitContext } from "./visit-label";
import { randomUUID as checkoutUUID } from "expo-crypto";
import { ProductOrders } from "./ProductOrders";
import { CheckoutInbox } from "./CheckoutInbox";
import { ProductPicture } from "./ProductPicture";
import { ServicePhoto } from "./ServicePhoto";
import { PublishedCover } from "./PublishedCover";
import { PublishedGoals } from "./PublishedGoals";
import { ConsultationLayout } from "./ConsultationLayout";
import { type PlanEditor, AreaPicker, CarePlanner } from "./CarePlanner";
import {
  areas,
  included,
  toggleArea,
  type Area,
  type Selection,
  type Plans,
} from "./care-plan";
import {
  localPage,
  localQuery,
  type LocalScope,
  type LocalPage,
  type LocalVenue,
} from "./local-venues";
import { ActionButton } from "./ActionButton";
import { PassportTimeline } from "./PassportTimeline";
import { ExpertReviewPanel } from "./ExpertReviewPanel";
import { passportConsultationArea } from "./passport-view";
import { ExpertPortfolio } from "./ExpertPortfolio";
import { ExpertDay } from "./ExpertDay";
import type { ManagerBookingStore } from "./manager-booking";
import { DiscoveryMap } from "./DiscoveryMap";
import { StudioDock } from "./StudioDock";
import { CustomerHome, BusinessHome, PassportIntro } from "./StudioHome";
import { StudioIcon } from "./StudioIcon";
import { WhatsappInboxConsent } from "./WhatsappInboxConsent";
import { WhatsappReminder } from "./WhatsappReminder";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AppState,
  Platform,
  Linking,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import {
  googlePlaces,
  EXPERT_CONSULTATION_NOTE,
  appointmentMessaging,
  expertConsultationFields,
  ApiError,
  type businessInventory,
  financialReconciliation,
  MvpApiClient,
  USER_ROLES,
  APPOINTMENT_STATUSES,
  nextAppointmentStatuses,
  businessAppointments,
  type AppointmentStatus,
  type DiscoverySearchResponse,
  customerAssistant,
  historicalBookingTarget,
  readPublishedBooking,
  type PublishedShareService,
  assistantServiceMatches,
  customerDemand,
  customerPanel,
  discoveryCategories,
  bookingBasket,
  productOrders,
  storefront,
  serviceMatch,
  type MvpBooking,
  type MvpCatalog,
  type MvpResult,
  type OrzellShareTarget,
} from "@beauty-platform/types";
import {
  additionalServices,
  basketServiceLabel,
  canBookSharedSelection,
  hasUnknownStaffLocations,
  initialBookingSelection,
  locationLabel,
  preferredStaffForBooking,
  readQuotedBookingSlots,
  staffForBooking,
  type CustomerBookingSlot,
} from "./booking-options";
import {
  connectionDestination,
  type BusinessView,
  type InsightSection,
  type Mode,
  type Screen,
} from "./navigation";
import {
  InsightNavigation,
  NavigationPane,
  WorkspaceNavigation,
} from "./WorkspaceNavigation";
import { DiscoveryCategories } from "./DiscoveryCategories";
import { IncomingService } from "./IncomingService";
import { KeyboardScreen } from "./KeyboardScreen";
import { OrzellBrand } from "./OrzellBrand";
import { businessBookingEmail } from "./src/business-customers";
import {
  BusinessCustomers,
  type CustomerCreate,
  type NoteCreate,
} from "./BusinessCustomers";
import { TeamSchedule } from "./PersonnelSchedule";
import { BusinessSetup } from "./BusinessSetup";
import { StorefrontHeader } from "./StorefrontHeader";
import { StorefrontSections } from "./StorefrontSections";
import { ServiceUnits } from "./ServiceUnits";
import { ServiceMenu } from "./ServiceMenu";
import { ProductInventory } from "./ProductInventory";
import { AppointmentMaterials } from "./AppointmentMaterials";
import { BusinessB2B } from "./BusinessB2B";
import { PickupRecovery } from "./pickup-recovery";
import { PublicProducts } from "./PublicProducts";
import { BusinessConnections } from "./BusinessConnections";
import { BusinessDemand } from "./BusinessDemand";
import { CustomerNotifications } from "./CustomerNotifications";
import { ConversationSafety } from "./ConversationSafety";
import { PublicContentReport } from "./PublicContentReport";
import { CustomerDemandRequests } from "./CustomerDemandRequests";
import { DemandNotices } from "./DemandNotices";
import { CustomerBusinesses } from "./CustomerBusinesses";
import { LaunchInterestPanel } from "./LaunchInterestPanel";
import { AccountDeletion } from "./AccountDeletion";
import { AssistantPanel } from "./AssistantPanel";
import { CustomerAssistantResult } from "./CustomerAssistantResult";
import { BusinessAssistantResult } from "./BusinessAssistantResult";
import { ProfessionalAssistantResult } from "./ProfessionalAssistantResult";
import { BusinessGrowthSummary } from "./BusinessGrowthSummary";
import { FinanceIntegrity } from "./FinanceIntegrity";
import { AICostOverview } from "./AICostOverview";
import { AccountingExport } from "./AccountingExport";
import { OperatingExpenses } from "./OperatingExpenses";
import { ServiceContribution } from "./ServiceContribution";
import { FinancialForecast } from "./FinancialForecast";
import { CashDesk } from "./CashDesk";
import { ticketDesk, type InventoryUnit } from "@beauty-platform/types";
import { operatorAccess } from "./operator-access";
import { TicketDesk, TicketOperatorSettings } from "./TicketDesk";
import { DailyClose } from "./DailyClose";
import { FinancialReconciliation } from "./FinancialReconciliation";
import { StaffFinance } from "./StaffFinance";
import { RecoveryReview } from "./RecoveryReview";
import { AppointmentCollection } from "./AppointmentCollection";
import { AppointmentReschedule } from "./AppointmentReschedule";
import type { PendingReturn } from "./TicketReturn";
import { SalesTicket } from "./SalesTicket";
import type { TicketDraft } from "./sales-ticket";
import type { CollectionCommand } from "./appointment-collection";
import { parsePassportPage, appendPassportPage } from "./passport-page";
import { PassportAssistant } from "./PassportAssistant";
import { VisualJourney, VisualReadiness } from "./VisualJourney";
import { VisualPermissionCenter } from "./VisualPermissionCenter";
import { BusinessIntelligenceSetup } from "./BusinessIntelligenceSetup";
import {
  AppText as Text,
  createThemedStyles,
  useOrzellColorScheme,
  useOrzellPalette,
  todayIso,
  bookingDateError,
  statusLabels,
  outcomeLabels,
  formatPrice,
  formatMinorUnits,
} from "./ui";

const showAppointmentMessaging =
  process.env.EXPO_PUBLIC_ORZELL_APPOINTMENT_MESSAGING === "true";

const policyLinks = publicPolicyLinks(process.env.EXPO_PUBLIC_API_URL);

const connection = connectMobile(
  process.env.EXPO_PUBLIC_API_URL,
  Platform.OS === "ios" && !__DEV__,
  (url) => new MvpApiClient(url),
);
type Business = {
  canReadFinance?: boolean;
  canWriteFinance?: boolean;
  canManageTicketOperators?: boolean;
  canManageSchedule?: boolean;
  canManageAppointments?: boolean;
  canManageInventory?: boolean;
  canReadInventory?: boolean;
  id: string;
  name: string;
  isVerified: boolean;
  description?: string;
  timezone?: string;
  coverImageUrl?: string | null;
  logoUrl?: string | null;
  city?: string | null;
  district?: string | null;
};
const discoveryModes = {
  service: { path: "services", label: "Hizmet" },
  business: { path: "businesses", label: "İşletme" },
  professional: { path: "professionals", label: "Uzman" },
  smart: { path: "match", label: "Akıllı eşleştirme" },
};
type DiscoveryMode = keyof typeof discoveryModes;
type MobileDiscoveryMatch = storefront.Storefront &
  Pick<
    DiscoverySearchResponse["items"][number],
    "businessId" | "name" | "verified" | "city" | "services" | "professionals"
  > &
  Partial<
    Pick<
      DiscoverySearchResponse["items"][number],
      "rating" | "googleRating" | "district" | "description"
    >
  >;
type DiscoveryCategoryFilter = discoveryCategories.DiscoveryCategoryFilter;
type MobileBooking = MvpBooking & {
  bookingLabel?: string | null;
  requestedProducts?: bookingBasket.RequestedProduct[] | null;
  own?: customerPanel.OwnBooking;
  endsAt?: string;
  updatedAt?: string;
  staffId?: string | null;
  locationId?: string | null;
  customerName?: string | null;
  staffName?: string | null;
  businessCustomerId?: string | null;
};

function StaffStars({
  booking,
  busy,
  submit,
}: {
  booking: customerPanel.OwnBooking;
  busy: boolean;
  submit: (score: number) => void;
}) {
  const [score, pick] = useState(0);
  if (!booking.staffName || !booking.staffId) return null;
  return (
    <View style={{ gap: 8 }}>
      <Text>{booking.staffName} · Uzman değerlendirmesi</Text>
      {booking.staffScore ? (
        <Text>Puanınız: {booking.staffScore}/5</Text>
      ) : (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityState={{ checked: n === score }}
                accessibilityLabel={n + " yıldız"}
                disabled={busy}
                onPress={() => pick(n)}
                style={{
                  minWidth: 44,
                  minHeight: 46,
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Text style={{ fontSize: 26 }}>{n <= score ? "★" : "☆"}</Text>
              </Pressable>
            ))}
          </View>
          {score > 0 && (
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => submit(score)}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text>Uzman puanını gönder · {score}/5</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
function asMobileBooking(own: customerPanel.OwnBooking): MobileBooking {
  return { ...own, own, service: { name: own.serviceName } };
}

const actionLabels: Record<string, string> = {
  CONFIRMED: "Randevuyu onayla",
  CHECKED_IN: "Müşteri geldi",
  IN_PROGRESS: "İşlemi başlat",
  COMPLETED: "İşlemi tamamla",
  CANCELLED: "Randevuyu iptal et",
  NO_SHOW: "Katılım olmadı olarak işaretle",
};
function businessLabel(b: Business, values: Business[], selectedId?: string) {
  const duplicates = values.filter(
    (item) =>
      item.name.trim().toLocaleLowerCase("tr") ===
      b.name.trim().toLocaleLowerCase("tr"),
  );
  let suffix = "";
  if (duplicates.length > 1) {
    let length = 6;
    while (
      length < b.id.length &&
      duplicates.some(
        (item) =>
          item.id !== b.id && item.id.slice(-length) === b.id.slice(-length),
      )
    )
      length++;
    suffix = ` · ${b.id.slice(-length)}`;
  }
  return `${b.name}${suffix}${selectedId === b.id ? " · Seçili ✓" : ""}`;
}
const dateLabel = (value: string, timeZone?: string) =>
  new Date(value).toLocaleString("tr-TR", {
    timeZone,
    day: "numeric",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function App() {
  const palette = useOrzellPalette();
  if (connection) return <ConnectedApp api={connection} />;
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: "center",
        padding: 24,
        backgroundColor: palette.background,
      }}
    >
      <Text
        accessibilityRole="header"
        style={{ fontSize: 22, fontWeight: "600" }}
      >
        Bağlantı ayarı eksik veya geçersiz
      </Text>
      <Text style={{ marginTop: 12 }}>
        Bu sürümde güvenli bağlantı kurulamıyor. Güncel sürümü kontrol edin veya
        ORZELL desteğine başvurun.
      </Text>
    </ScrollView>
  );
}

function ConnectedApp({ api }: { api: MvpApiClient }) {
  const palette = useOrzellPalette();
  const styles = useAppStyles();
  const scheme = useOrzellColorScheme();
  const [user, setUser] = useState<{ id: string; role: string } | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authMode, setAuthMode] = useState<"login" | "register">("login");
  const [mode, setMode] = useState<Mode>("customer");
  const [sector, setSector] = useState<number>();
  const [exploring, setExploring] = useState(false);
  const [screen, setScreen] = useState<Screen>("discover");
  const [businessView, setBusinessView] = useState<BusinessView>("daily");
  const [insightSection, setInsightSection] = useState<InsightSection>("cash");
  const workspaceScroll = useRef<ScrollView>(null);
  const [busy, setBusy] = useState(false);
  const actionInFlight = useRef(false);
  const [readFailure, setReadFailure] = useState<Screen | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [refresh, setRefresh] = useState(0);
  const planEditor = useRef<PlanEditor>(null);
  const [choice, setChoice] = useState<Selection>("hair");
  const [reportFocused, setReportFocused] = useState<Area | null>(null);
  const [planFirst, setPlanFirst] = useState(false);
  const [visualPrivacyRevision, setVisualPrivacyRevision] = useState(0);
  const [plans, setPlans] = useState<Plans>({});
  const [visualInputs, setVisualInputs] = useState<
    Partial<Record<Area, { intent: string; target: string }>>
  >({});
  const [discoveryMode, setDiscoveryMode] = useState<DiscoveryMode>("service");
  const [mapMode, setMapMode] = useState(false);
  const [mapSearchOpen, setMapSearchOpen] = useState(false);
  const [discoveryQuery, setDiscoveryQuery] = useState("");
  const [discoveryCategory, setDiscoveryCategory] =
    useState<DiscoveryCategoryFilter | null>(null);
  const [matchCity, setMatchCity] = useState("");
  const [verifiedMatchesOnly, setVerifiedMatchesOnly] = useState(true);
  const [area, setArea] = useState<LocalPage>();
  const [regionSearch, setRegionSearch] = useState<LocalScope>();
  const regionalEpoch = useRef(0);
  const [areaVenue, setAreaVenue] = useState<LocalVenue>();
  const [matches, setMatches] = useState<MobileDiscoveryMatch[]>([]);
  const [discoveryCursor, setDiscoveryCursor] = useState<string | null>(null);
  const [preferredStaffId, setPreferredStaffId] = useState("");
  const [searched, setSearched] = useState(false);
  const [catalog, setCatalog] = useState<MvpCatalog | null>(null);
  const [extraIds, setExtraIds] = useState<string[]>([]);
  const [products, setProducts] = useState<
    (bookingBasket.RequestedProduct & { publicThumbnail?: string | null })[]
  >([]);
  const [productReview, setProductReview] = useState<productOrders.Review[]>(
    [],
  );
  const productConflict = products.some((p) =>
    productOrders.productChange(p, productReview),
  );
  const [adding, setAdding] = useState(false);
  const [serviceCounts, setServiceCounts] = useState<Record<string, string>>(
    {},
  );
  function resetBasket() {
    setServiceCounts({});
    setExtraIds([]);
    setProducts([]);
    setProductReview([]);
    setAdding(false);
  }
  const [serviceId, setServiceId] = useState("");
  const [locationId, setLocationId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [availabilityNotice, setAvailabilityNotice] = useState("");
  const [emptyQuote, setEmptyQuote] = useState("");
  const [demandDraft, setDemandDraft] = useState("");
  const [slots, setSlots] = useState<CustomerBookingSlot[]>([]);
  const [pendingSlot, setPendingSlot] = useState<CustomerBookingSlot | null>(
    null,
  );
  const [consultationChoice, setConsultationChoice] = useState<{
    actorId: string;
    businessId: string;
    serviceId: string;
    locationId: string;
    slot: CustomerBookingSlot;
  } | null>(null);
  const consultationRequested =
    user?.role === "CUSTOMER" &&
    !!consultationChoice &&
    consultationChoice.actorId === user.id &&
    consultationChoice.businessId === catalog?.id &&
    consultationChoice.serviceId === serviceId &&
    consultationChoice.locationId === locationId &&
    consultationChoice.slot === pendingSlot;
  const [bookings, setBookings] = useState<MobileBooking[]>([]);
  const [bookingCursor, setBookingCursor] = useState<string | null>(null);
  const [selected, setSelected] = useState<MobileBooking | null>(null);
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);
  const [agendaDate, setAgendaDate] = useState<{
    businessId: string;
    day: string;
  } | null>(null);
  const [bookingEntry, setBookingEntry] = useState<{
    businessId: string;
    customerId: string;
    revision: number;
  } | null>(null);
  const [crmEntry, setCrmEntry] = useState<{
    businessId: string;
    customerId: string;
  } | null>(null);
  const [visitTarget, setVisitTarget] = useState<AppointmentStatus | null>(
    null,
  );
  const [visitReason, setVisitReason] = useState("");
  const [visitHistory, setVisitHistory] = useState<Awaited<
    ReturnType<typeof businessAppointments.readAppointmentHistory>
  > | null>(null);
  const visitStatus = APPOINTMENT_STATUSES.find(
    (status) => status === selected?.status,
  );
  const visitActions = visitStatus ? nextAppointmentStatuses(visitStatus) : [];
  const [result, setResult] = useState<MvpResult | null>(null);
  const [resultRead, setResultRead] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [passport, setPassport] = useState<
    ReturnType<typeof parsePassportPage>["items"]
  >([]);
  const [passportCursor, setPassportCursor] = useState<string | null>(null);
  const [passportStart, setPassportStart] = useState<"history" | "photos">(
    "history",
  );
  const [passportArea, setPassportArea] = useState<"HAIR" | "SKIN" | "NAIL">(
    "HAIR",
  );
  const [passportReady, setPassportReady] = useState(false);
  const passportEpoch = useRef(0);
  const [access, setAccess] = useState<{
    userId: string;
    state: "locked" | "failed" | "ready";
    salons: ticketDesk.Salon[];
    version: number;
  }>();
  const operatorUser = user?.id;
  const operatorRetry = useRef<(() => Promise<void>) | undefined>(undefined);
  useEffect(() => {
    setAccess(undefined);
    if (!operatorUser) return;
    const gate = operatorAccess(
      () => ticketDesk.listSalons(api),
      (state, grants) => {
        setAccess((previous) => {
          const prior =
            previous?.userId === operatorUser ? previous : undefined;
          const salons = grants ?? prior?.salons ?? [];
          // Older servers cannot prove continuity across a background interval.
          const reset =
            grants &&
            (grants.some((item) => !item.grantedAt) ||
              JSON.stringify(grants) !== JSON.stringify(prior?.salons));
          return {
            userId: operatorUser,
            state,
            salons,
            version: (prior?.version ?? 0) + (reset ? 1 : 0),
          };
        });
      },
    );
    operatorRetry.current = gate.refresh;
    const subscription = AppState.addEventListener("change", (state) =>
      gate.change(state === "active"),
    );
    gate.change(AppState.currentState === "active");
    return () => {
      operatorRetry.current = undefined;
      subscription.remove();
      gate.dispose();
    };
  }, [operatorUser]);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [business, setBusiness] = useState<Business | null>(null);
  const [restock, setRestock] = useState<{
    businessId: string;
    query: string;
    unit: InventoryUnit;
  }>();
  const [creatingBusiness, setCreatingBusiness] = useState(false);
  const [name, setName] = useState("");
  const [summary, setSummary] = useState("");
  const [revenue, setRevenue] =
    useState<financialReconciliation.RevenueSummary | null>(null);
  const keys = useRef(new Map<string, string>());
  // Holds uncertain writes across screen changes within this signed-in session.
  const [checkoutRevision, recheckCheckout] = useState(0);
  const [pickupRecovery, setPickupRecovery] = useState(
    () => new PickupRecovery(),
  );
  const pendingCollections = useRef(new Map<string, CollectionCommand>());
  const pendingReturns = useRef(new Map<string, PendingReturn>());
  const pendingTickets = useRef(new Map<string, TicketDraft>());
  const pendingNotes = useRef(new Map<string, NoteCreate>());
  const pendingCustomers = useRef(new Map<string, CustomerCreate>());
  const pendingManagerBookings = useRef<ManagerBookingStore>(new Map());
  const pendingProductImports = useRef(
    new Map<string, businessInventory.ConfirmedProductImport>(),
  );
  const pendingStock = useRef(
    new Map<string, businessInventory.ConfirmedStockMovement>(),
  );
  const reset = () => {
    setMode("customer");
    setReadFailure(null);
    setLoading(false);
    setScreen("discover");
    setSector(undefined);
    setExploring(false);
    setBusinessView("daily");
    setInsightSection("cash");
    setName("");
    setCreatingBusiness(false);
    resetBasket();
    setConsultationChoice(null);
    setServiceId("");
    setLocationId("");
    setStaffId("");
    setAvailabilityNotice("");
    setSlots([]);
    setPendingSlot(null);
    setDate(todayIso());
    setDiscoveryMode("service");
    setMapMode(false);
    setMapSearchOpen(false);
    setDiscoveryQuery("");
    setDiscoveryCategory(null);
    setMatchCity("");
    setVerifiedMatchesOnly(true);
    setDiscoveryCursor(null);
    setPreferredStaffId("");
    regionalEpoch.current++;
    setArea(undefined);
    setRegionSearch(undefined);
    setAreaVenue(undefined);
    setMatches([]);
    setSearched(false);
    setCatalog(null);
    setBookings([]);
    setBookingCursor(null);
    setAgendaDate(null);
    setCrmEntry(null);
    setBookingEntry(null);
    setVisitTarget(null);
    setVisitReason("");
    setVisitHistory(null);
    setSelected(null);
    setResult(null);
    setResultRead("idle");
    passportEpoch.current += 1;
    setPassport([]);
    setPassportCursor(null);
    setPassportReady(false);
    setBusinesses([]);
    setBusiness(null);
    setRestock(undefined);
    setRevenue(null);
    setPlans({});
    setChoice("hair");
    setReportFocused(null);
    setPlanFirst(false);
    setVisualInputs({});
    setSummary("");
    setCancelTarget(null);
    keys.current.clear();
  };
  function invalidatePrivateVisualViews() {
    planEditor.current?.revoke();
    setReportFocused(null);
    setPlanFirst(false);
    setVisualInputs({});
    setVisualPrivacyRevision((value) => value + 1);
    passportEpoch.current += 1;
    setPassport([]);
    setPassportCursor(null);
    setPassportReady(false);
  }
  function endLocalSession() {
    setPickupRecovery(new PickupRecovery());
    setUser(null);
    setAccess(undefined);
    setEmail("");
    setPassword("");
    setAuthMode("login");
    reset();
  }
  useEffect(
    () =>
      api.onSessionExpired(() => {
        endLocalSession();
        setNotice("Oturumun sona erdi. Yeniden giriş yap.");
      }),
    [],
  );
  function report(error: unknown) {
    setNotice(
      error instanceof ApiError
        ? error.status === 401
          ? "Oturumun sona erdi. Yeniden giriş yap."
          : error.status === 403
            ? "Bu işlem için yetkin yok."
            : error.status >= 500
              ? "Sunucuya ulaşılamadı. Ödeme veya stok işlemini tekrarlamadan önce kaydı kontrol et."
              : error.message
        : "Bağlantı kurulamadı. Yeniden deneyin.",
    );
  }
  async function run(action: () => Promise<void>) {
    // Lock synchronously: a second press can arrive before busy renders.
    if (actionInFlight.current) return;
    actionInFlight.current = true;
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch (error) {
      report(error);
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }
  const readBusinessId = screen === "workspace" ? undefined : business?.id;
  // Each screen owns its read request. Cleanup prevents a late response from another account/business restoring stale data.
  useEffect(() => {
    if (!user) return;
    let current = true;
    const load = async () => {
      if (!["bookings", "passport", "workspace", "insights"].includes(screen))
        return;
      setReadFailure(null);
      setLoading(true);
      try {
        if (screen === "bookings") {
          setBookings([]);
          setBookingCursor(null);
          if (mode === "customer") {
            const page = await customerPanel.readOwnBookings(api, user.id);
            if (current) {
              setBookings(page.items.map(asMobileBooking));
              setBookingCursor(page.nextCursor);
            }
          } else if (business && !business.timezone) {
            const items = await api.request<MvpBooking[]>(
              `/businesses/${business.id}/appointments`,
            );
            if (current) setBookings(items);
          }
        } else if (screen === "passport" && mode === "customer") {
          passportEpoch.current += 1;
          setPassport([]);
          setPassportCursor(null);
          setPassportReady(false);
          const value = parsePassportPage(
            await api.request<unknown>("/mvp/v1/passport"),
          );
          if (current) {
            setPassport(value.items);
            setPassportCursor(value.nextCursor);
            setPassportReady(true);
          }
        } else if (screen === "workspace" && mode === "business") {
          const values = await api.request<Business[]>("/businesses");
          if (current) {
            setBusinesses(values);
            setBusiness(
              (current) =>
                values.find((item) => item.id === current?.id) ??
                (values.length === 1 ? (values[0] ?? null) : null),
            );
            setRevenue(null);
            if (values.length === 1 && values[0]) setName(values[0].name);
          }
        } else if (screen === "insights" && mode === "business" && business) {
          setRevenue(null);
          if (!business.canReadFinance) return;
          const value = await financialReconciliation.readRevenueSummary(
            api,
            business.id,
          );
          if (current) setRevenue(value);
        }
      } catch (error) {
        if (current) {
          setReadFailure(screen);
          report(error);
        }
      } finally {
        if (current) setLoading(false);
      }
    };
    void load();
    return () => {
      current = false;
      passportEpoch.current += 1;
      setLoading(false);
    };
    // Identity and workspace determine ownership; input edits never repeat a read.
  }, [user?.id, mode, screen, readBusinessId, refresh]);
  async function loadMorePassport() {
    if (!passportReady || !passportCursor || loading || !user) return;
    const cursor = passportCursor;
    const epoch = passportEpoch.current;
    const page = parsePassportPage(
      await api.request<unknown>(
        "/mvp/v1/passport?after=" + encodeURIComponent(cursor),
      ),
    );
    if (epoch !== passportEpoch.current) return;
    const next = appendPassportPage(passport, page, cursor);
    setPassport(next.items);
    setPassportCursor(next.nextCursor);
  }
  function navigate(next: Screen) {
    if (busy) return;
    setNotice("");
    setCrmEntry(null);
    setBookingEntry(null);
    setSelected(null);
    setResult(null);
    setResultRead("idle");
    setSummary("");
    setCancelTarget(null);
    setPassportStart("history");
    setPassportArea("HAIR");
    setScreen(next);
  }
  const key = (operation: string) => {
    let value = keys.current.get(operation);
    if (!value) {
      value = `mvp-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      keys.current.set(operation, value);
    }
    return value;
  };
  function reviewVisit(booking: customerPanel.OwnBooking) {
    return (
      <>
        {googleScore(booking.googleRating)}
        <StaffStars
          key={booking.id}
          booking={booking}
          busy={busy}
          submit={(score) =>
            void run(async () => {
              const staffScore = await customerPanel.rateStaff(
                api,
                booking,
                score,
              );
              const update = (item: MobileBooking) =>
                item.own?.id === booking.id &&
                item.own.businessId === booking.businessId
                  ? asMobileBooking({ ...item.own, staffScore })
                  : item;
              setSelected((item) => (item ? update(item) : item));
              setBookings((items) => items.map(update));
            })
          }
        />
      </>
    );
  }
  function googleScore(value: unknown) {
    const score = googlePlaces.parseGoogleRating(value);
    if (!score) return null;
    const url = score.writeUrl;
    return (
      <View style={styles.row}>
        <Text style={styles.small}>
          {googlePlaces.googleRatingLabel(score)}
        </Text>
        {url &&
          button(
            "Google’da değerlendir ↗",
            async () => {
              await Linking.openURL(url);
            },
            true,
          )}
      </View>
    );
  }
  const button = (
    label: string,
    action: () => Promise<void>,
    secondary = false,
  ) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy}
      style={[
        styles.button,
        secondary && styles.secondaryButton,
        busy && styles.disabled,
      ]}
      onPress={() => void run(action)}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>
        {label}
      </Text>
    </Pressable>
  );
  const policyNavigation = policyLinks.length ? (
    <View style={styles.policyNavigation}>
      {policyLinks.map(({ label, url }) => (
        <Pressable
          key={url}
          accessibilityRole="link"
          disabled={busy}
          onPress={() => void run(() => Linking.openURL(url))}
          style={styles.policyLink}
        >
          <Text style={styles.policyLabel}>{label}</Text>
        </Pressable>
      ))}
    </View>
  ) : null;
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
    secure = false,
  ) => (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={palette.muted}
      value={value}
      onChangeText={change}
      secureTextEntry={secure}
      {...(secure
        ? {
            autoCorrect: false,
            autoComplete:
              authMode === "register"
                ? ("new-password" as const)
                : ("current-password" as const),
            returnKeyType: "done" as const,
            onSubmitEditing: () => {
              if (!busy) void run(() => authenticate(authMode));
            },
          }
        : {})}
      autoCapitalize="none"
      editable={!busy}
      style={styles.input}
      maxLength={secure ? 128 : 2000}
    />
  );
  async function authenticate(action: "login" | "register") {
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setNotice("Geçerli bir e-posta adresi girin.");
      return;
    }
    if (!password || (action === "register" && password.length < 12)) {
      setNotice(
        action === "register"
          ? "Hesap oluşturmak için şifreniz en az 12 karakter olmalı."
          : "Şifrenizi girin.",
      );
      return;
    }
    reset();
    try {
      const value = await api.signIn(action, normalizedEmail, password);
      if (!USER_ROLES.some((role) => role === value.role)) {
        await api.logout();
        throw new Error("Invalid account role");
      }
      setPassword("");
      if (value.role !== "CUSTOMER") {
        setMode("business");
        setScreen("workspace");
      }
      setPickupRecovery(new PickupRecovery());
      setUser(value);
    } catch (error) {
      if (
        error instanceof ApiError &&
        [400, 401, 409, 429].includes(error.status)
      ) {
        setNotice(
          error.status === 401
            ? "E-posta veya şifre hatalı. Bilgilerinizi kontrol edin."
            : error.status === 409
              ? "Bu e-posta zaten kayıtlı. Giriş yap seçeneğini kullanın."
              : error.status === 429
                ? "Çok fazla deneme yapıldı. Bir dakika sonra yeniden deneyin."
                : "Bilgileri kontrol edin. Yeni hesap için şifre en az 12 karakter olmalı.",
        );
        return;
      }
      throw error;
    }
  }
  function clearDiscoveryResults() {
    regionalEpoch.current++;
    setRegionSearch(undefined);
    setMatches([]);
    setDiscoveryCursor(null);
    setSearched(false);
  }
  async function search(
    after?: string,
    selectedCategory?: DiscoveryCategoryFilter,
  ) {
    if (after && regionSearch && !selectedCategory) {
      const epoch = regionalEpoch.current;
      const page = localPage(
        regionSearch,
        await api.request<DiscoverySearchResponse>(
          localQuery(regionSearch.city, regionSearch.district, after),
        ),
        after,
      );
      if (epoch !== regionalEpoch.current) return;
      setMatches((previous) => {
        const seen = new Set(previous.map(({ businessId }) => businessId));
        return [
          ...previous,
          ...page.items.filter(({ businessId }) => !seen.has(businessId)),
        ];
      });
      setDiscoveryCursor(page.nextCursor);
      return;
    }
    const mode = selectedCategory ? "service" : discoveryMode;
    const value = selectedCategory ? "" : discoveryQuery.trim();
    const category = selectedCategory ?? discoveryCategory;
    if (!value && !(mode === "service" && category)) {
      setNotice("Aramak istediğin adı yaz.");
      return;
    }
    if (!after) clearDiscoveryResults();
    const response =
      mode === "smart"
        ? await serviceMatch
            .readServiceMatches(
              api,
              {
                service: value,
                city: matchCity,
                verifiedOnly: verifiedMatchesOnly,
              },
              after,
            )
            .then(({ items, nextCursor }) => ({
              items: items.map((item) => ({ ...item, professionals: [] })),
              nextCursor,
            }))
        : await api.request<DiscoverySearchResponse>(
            `/discovery/${discoveryModes[mode].path}?${discoveryCategories.discoveryQueryParams(mode, value, category, after)}`,
          );
    if (after && response.nextCursor === after)
      throw new Error("Discovery cursor did not advance");
    setMatches((previous) => {
      const hits = response.items.map((item) =>
        "logoUrl" in item ? { ...item, ...storefront.storefront(item) } : item,
      );
      if (!after) return hits;
      const seen = new Set(previous.map(({ businessId }) => businessId));
      return [
        ...previous,
        ...hits.filter(({ businessId }) => !seen.has(businessId)),
      ];
    });
    setDiscoveryCursor(response.nextCursor);
    setSearched(true);
    if (!after) setMapSearchOpen(false);
  }
  async function checkSavedDemand(id: string) {
    const { city, items } = await customerDemand.checkDemandSelection(api, id);
    setCatalog(null);
    regionalEpoch.current++;
    setRegionSearch(undefined);
    setDiscoveryMode("smart");
    setDiscoveryQuery("");
    setDiscoveryCategory(null);
    setMatchCity(city);
    setVerifiedMatchesOnly(false);
    setDiscoveryCursor(null);
    setMatches(items.map((item) => ({ ...item, professionals: [] })));
    setSearched(true);
    setMapSearchOpen(false);
    setScreen("discover");
  }
  async function loadQuotedSlots(
    currentCatalog: MvpCatalog,
    selection: {
      serviceId: string;
      locationId: string;
      staffId: string;
      date: string;
      extra?: string[];
      serviceQuantities?: string;
    },
  ) {
    setAvailabilityNotice("");
    setEmptyQuote("");
    setDemandDraft("");
    setSlots([]);
    setPendingSlot(null);
    const dateError = bookingDateError(
      selection.date,
      todayIso(0, currentCatalog.timezone),
    );
    if (dateError) {
      setAvailabilityNotice(dateError);
      return;
    }
    if (selection.extra?.length && !selection.staffId) {
      setAvailabilityNotice(
        "Sepetteki tüm hizmetler için ortak bir uzman seç.",
      );
      return;
    }
    const eligibleStaffIds = staffForBooking(
      currentCatalog,
      selection.serviceId,
      selection.locationId,
    )
      .filter(
        ({ id, services }) =>
          (!selection.staffId || id === selection.staffId) &&
          selection.extra?.every((extra) =>
            services.some((s) => s.serviceId === extra),
          ) !== false,
      )
      .map(({ id }) => id);
    const query = new URLSearchParams({
      locationId: selection.locationId,
      serviceId: selection.serviceId,
      date: selection.date,
      ...(selection.serviceQuantities
        ? { serviceQuantities: selection.serviceQuantities }
        : {}),
      ...(selection.extra?.length ? { extra: selection.extra.join(",") } : {}),
      ...(selection.staffId ? { staffMemberId: selection.staffId } : {}),
    });
    try {
      const value = await api.request<unknown>(
        `/businesses/${currentCatalog.id}/availability?${query}`,
      );
      const available = readQuotedBookingSlots(value, eligibleStaffIds);
      if (
        available.some(
          (s) =>
            s.quote.currency !==
            currentCatalog.services.find((x) => x.id === selection.serviceId)
              ?.currency,
        )
      )
        throw new Error("Para birimi değişti. Kataloğu yenile.");
      setSlots(available);
      if (!available.length) {
        setEmptyQuote(
          JSON.stringify([
            selection.serviceQuantities,
            ...(selection.extra ?? []),
            currentCatalog.id,
            selection.serviceId,
            selection.locationId,
            selection.staffId,
            selection.date,
          ]),
        );
        setAvailabilityNotice(
          "Bu tarih için müsait saat bulunamadı. Başka bir gün veya şube seçebilirsin.",
        );
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) throw error;
      setAvailabilityNotice(
        error instanceof ApiError && error.status === 404
          ? "Seçilen şube, hizmet ve profesyonel birlikte rezervasyona açık değil."
          : "Güncel saat ve fiyat bilgisi alınamadı. Yeniden deneyebilirsin.",
      );
    }
  }
  async function choose(
    b: Pick<Business, "id">,
    recommendedServiceId?: string,
    recommendedStaffId?: string,
    verifiedCatalog?: MvpCatalog,
    showAvailability = false,
  ) {
    const value =
      verifiedCatalog ??
      (await api.request<MvpCatalog>(`/mvp/v1/catalog/${b.id}`));
    if (value.id !== b.id) throw new Error("Catalog scope mismatch");
    setCatalog(null);
    setAvailabilityNotice("");
    setEmptyQuote("");
    setDemandDraft("");
    setSlots([]);
    setPendingSlot(null);
    resetBasket();
    setConsultationChoice(null);
    setServiceId("");
    setStaffId("");
    setLocationId("");
    const expert = value.staff.find(({ id }) => id === recommendedStaffId);
    const expertServices = expert
      ? value.services.filter(({ id }) =>
          expert.services.some(({ serviceId }) => serviceId === id),
        )
      : [];
    const service = recommendedServiceId
      ? value.services.find(({ id }) => id === recommendedServiceId)
      : expertServices.length === 1
        ? expertServices[0]
        : undefined;
    const preferred = expertServices.length ? (expert?.id ?? "") : "";
    const selection = service
      ? initialBookingSelection(value, service.id, recommendedStaffId)
      : {
          locationId:
            value.locations.length === 1 ? value.locations[0]!.id : "",
          staffId: "",
        };
    setPreferredStaffId(preferred || selection.staffId);
    if (recommendedServiceId && !service)
      setNotice("Bu hizmet artık rezervasyona açık değil.");
    if (recommendedStaffId && !expertServices.length)
      setNotice("Bu uzmanın şu anda rezervasyona açık bir hizmeti yok.");
    if (service) setServiceId(service.id);
    setLocationId(selection.locationId);
    setStaffId(selection.staffId);
    setAreaVenue(undefined);
    setCatalog(value);
    setScreen("discover");
    workspaceScroll.current?.scrollTo({ y: 0, animated: false });
    const today = todayIso(0, value.timezone);
    setDate(today);
    if (showAvailability && service && selection.staffId) {
      await loadQuotedSlots(value, {
        ...selection,
        serviceId: service.id,
        date: today,
      });
    }
  }
  async function openPublishedService(
    target: OrzellShareTarget,
    verify: () => Promise<PublishedShareService | null>,
    expiresAt?: string,
    city?: string,
  ) {
    const current = () =>
      expiresAt === undefined || Date.parse(expiresAt) > Date.now();
    if (!current()) {
      setNotice("Bu önerinin süresi doldu.");
      return;
    }
    const [verified, currentCatalog] = await Promise.all([
      verify(),
      api.request<MvpCatalog>(
        `/mvp/v1/catalog/${encodeURIComponent(target.businessId)}`,
      ),
    ]);
    if (!current()) {
      setNotice("Bu önerinin süresi doldu.");
      return;
    }
    const publication =
      verified && city
        ? serviceMatch.filterPublicationByCity(verified, city)
        : verified;
    const locationIds = city
      ? new Set(publication?.locations.map((x) => x.id))
      : null;
    const catalog = locationIds
      ? {
          ...currentCatalog,
          locations: currentCatalog.locations.filter((location) =>
            locationIds.has(location.id),
          ),
        }
      : currentCatalog;
    if (
      !publication?.locations.length ||
      !publication.professionals.length ||
      !canBookSharedSelection(catalog, target)
    ) {
      setNotice(
        city
          ? "Seçilen şehirde bu hizmet için açık şube bulunamadı."
          : "Bu hizmetin randevu seçenekleri şu anda açık değil.",
      );
      return;
    }
    await choose(
      { id: target.businessId },
      target.serviceId,
      target.professionalId,
      catalog,
      true,
    );
  }
  function rebook(target: OrzellShareTarget | null) {
    if (!target) return null;
    return (
      <>
        {button(
          target.professionalId
            ? "Aynı uzmanla tekrar randevu"
            : "Tekrar randevu al",
          () =>
            openPublishedService(target, () =>
              readPublishedBooking(api, target),
            ),
        )}
        {target.professionalId &&
          button(
            "Diğer uzmanları gör",
            async () => {
              const alternative = {
                businessId: target.businessId,
                serviceId: target.serviceId,
              };
              await openPublishedService(alternative, () =>
                readPublishedBooking(api, alternative),
              );
            },
            true,
          )}
      </>
    );
  }
  async function openSharedBooking(target: OrzellShareTarget) {
    if (user?.role !== "CUSTOMER" || mode !== "customer") return false;
    let opened = false;
    await run(async () => {
      const value = await api.request<MvpCatalog>(
        `/mvp/v1/catalog/${encodeURIComponent(target.businessId)}`,
      );
      if (!canBookSharedSelection(value, target)) {
        setNotice(
          "Bağlantıdaki hizmet veya uzman artık rezervasyona açık değil.",
        );
        return;
      }
      await choose(
        { id: target.businessId },
        target.serviceId,
        target.professionalId,
        value,
      );
      opened = true;
    });
    return opened;
  }
  async function loadBookings(after?: string) {
    if (mode === "customer") {
      if (!user) return;
      const page = await customerPanel.readOwnBookings(api, user.id, after);
      const items = page.items.map(asMobileBooking);
      setBookings((previous) => {
        if (!after) return items;
        const seen = new Set(previous.map(({ id }) => id));
        return [...previous, ...items.filter(({ id }) => !seen.has(id))];
      });
      setBookingCursor(page.nextCursor);
      return;
    }
    setBookings(
      business && !business.timezone
        ? await api.request<MvpBooking[]>(
            `/businesses/${business.id}/appointments`,
          )
        : [],
    );
  }
  async function loadResult(item: MobileBooking) {
    setCancelTarget(null);
    setVisitTarget(null);
    setVisitReason("");
    setVisitHistory(null);
    setSelected(item);
    setSummary("");
    setResult(null);
    setResultRead("loading");
    try {
      const value = await api.request<{ result: MvpResult | null }>(
        `/mvp/v1/businesses/${item.businessId}/appointments/${item.id}/result`,
      );
      setResult(value.result);
      setResultRead("ready");
    } catch (error) {
      setResultRead("error");
      throw error;
    }
  }
  async function cancelSelectedAppointment() {
    if (
      mode !== "customer" ||
      !user ||
      !selected?.own ||
      cancelTarget !== selected.id ||
      !["PENDING", "CONFIRMED"].includes(selected.status) ||
      Date.parse(selected.startsAt) <= Date.now()
    )
      return;
    const own = selected.own;
    setCancelTarget(null);
    setSelected(null);
    setResult(null);
    setBookings([]);
    setBookingCursor(null);
    await customerPanel.cancelOwnBooking(api, user.id, own);
    setNotice("Randevunuz iptal edildi.");
    await loadBookings();
  }
  async function changeStatus(status: AppointmentStatus) {
    if (
      !selected ||
      mode !== "business" ||
      !business?.canManageAppointments ||
      selected.businessId !== business.id ||
      !selected.updatedAt ||
      !visitStatus ||
      visitTarget !== status ||
      !visitActions.includes(status)
    )
      return;
    const reason = visitReason.trim();
    if (
      reason.length > 500 ||
      (["CANCELLED", "NO_SHOW"].includes(status) && !reason)
    ) {
      setNotice(
        "İptal veya gelmedi durumunda 1–500 karakterlik gerekçe girin.",
      );
      return;
    }
    const current = selected;
    setVisitTarget(null);
    setVisitReason("");
    setVisitHistory(null);
    try {
      const receipt = await businessAppointments.changeAppointmentStatus(
        api,
        business.id,
        {
          id: current.id,
          businessId: current.businessId,
          status: visitStatus,
          updatedAt: current.updatedAt!,
        },
        status,
        reason,
      );
      setSelected({ ...current, ...receipt });
      await loadBookings();
      setNotice("Ziyaret durumu kaydedildi.");
    } catch (error) {
      // A conflicting or uncertain write must not leave a stale actionable visit.
      setSelected(null);
      setResult(null);
      setResultRead("idle");
      throw error;
    }
  }
  const venue = catalog
    ? areaVenue?.businessId === catalog.id
      ? areaVenue
      : matches.find((x) => x.businessId === catalog.id)
    : undefined;
  const selectedService = catalog?.services.find(
    (service) => service.id === serviceId,
  );
  const serviceBasket =
    selectedService && catalog
      ? [
          selectedService,
          ...extraIds.flatMap((id) =>
            catalog.services.filter((s) => s.id === id),
          ),
        ]
      : [];
  const unitText = (s: MvpCatalog["services"][number]) =>
    bookingBasket.perUnit(s.measure)
      ? (serviceCounts["id:" + s.id] ?? "1")
      : "1";
  const units = serviceBasket.map(unitText);
  const serviceQuantities = units.some((n) => n !== "1")
    ? units.join(",")
    : undefined;
  const catalogLines = serviceBasket.map((s, i) => ({
    ...s,
    price: bookingBasket.serviceAmount(s.price, units[i]!) ?? "",
  }));
  const invalidUnits = catalogLines.some((line) => !line.price);
  const basketStaff = catalog
    ? staffForBooking(catalog, serviceId, locationId).filter((s) =>
        extraIds.every((id) => s.services.some((x) => x.serviceId === id)),
      )
    : [];
  const basketPreference = staffId || (!locationId ? preferredStaffId : "");
  const extras =
    selectedService && catalog
      ? additionalServices(
          catalog.services,
          serviceBasket,
          basketStaff,
          basketPreference,
        )
      : [];
  const quotedSelection = JSON.stringify([
    serviceQuantities,
    ...extraIds,
    catalog?.id,
    serviceId,
    locationId,
    staffId,
    date,
  ]);
  const resultPath = selected
    ? `/mvp/v1/businesses/${selected.businessId}/appointments/${selected.id}`
    : "";
  const singleBusiness =
    !!business && businesses.length === 1 && businesses[0]?.id === business.id;
  const compactMapSearch =
    mapMode && searched && matches.some((item) => !!item.point);
  const searchCardHidden = compactMapSearch && !mapSearchOpen;
  const home =
    screen === "discover" &&
    !exploring &&
    !catalog &&
    !matches.length &&
    !discoveryQuery.trim() &&
    !searched;
  function browsePlan(category?: DiscoveryCategoryFilter) {
    if (busy) return;
    openDock("discover");
    setDiscoveryMode("service");
    setDiscoveryCategory(category ?? null);
    setDiscoveryQuery("");
    clearDiscoveryResults();
    if (category) void run(() => search(undefined, category));
  }
  function openDock(route: Screen | "home", section?: InsightSection) {
    if (busy) return;
    if (route === "discover" || route === "home") {
      setCatalog(null);
      setExploring(route === "discover");
      setSector(undefined);
      setMapMode(false);
      setMapSearchOpen(false);
      if (route === "home") {
        setDiscoveryQuery("");
        setDiscoveryCategory(null);
        setDiscoveryMode("service");
        clearDiscoveryResults();
        setMatchCity("");
        setVerifiedMatchesOnly(false);
      }
    }
    if (route === "b2b") setRestock(undefined);
    openWorkspaceDestination({
      screen: route === "home" ? "discover" : route,
      ...(section ? { section } : {}),
    });
    workspaceScroll.current?.scrollTo({ y: 0, animated: false });
  }
  function openWorkspaceDestination(route: {
    screen: Screen;
    section?: InsightSection;
  }) {
    if (busy) return;
    if (route.section) setInsightSection(route.section);
    navigate(route.screen);
  }
  return (
    <KeyboardScreen>
      <StatusBar
        barStyle={scheme === "dark" ? "light-content" : "dark-content"}
        backgroundColor={palette.background}
      />
      {user && (
        <View style={styles.header}>
          <OrzellBrand compact />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              mode === "customer" ? "Profilimi aç" : "İşletme menüsünü aç"
            }
            disabled={busy}
            onPress={() => openDock("account")}
            style={styles.accountLink}
          >
            <Text style={styles.modeLabel}>
              {mode === "customer" ? "Kişisel alan" : "İşletme alanı"}
            </Text>
            <StudioIcon
              name={mode === "customer" ? "account" : "menu"}
              size={19}
            />
          </Pressable>
        </View>
      )}
      <IncomingService
        api={api}
        canOpenNative={user?.role === "CUSTOMER" && mode === "customer"}
        busy={busy}
        onOpenNative={openSharedBooking}
      />
      <ScrollView
        ref={workspaceScroll}
        key={user ? JSON.stringify([user.id, mode, screen]) : "auth"}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {user && access?.userId === user.id && access.state === "failed" && (
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="alert">
              İşletme erişimi doğrulanamadı.
            </Text>
            <ActionButton
              title="Erişimi tekrar kontrol et"
              onPress={() => void operatorRetry.current?.()}
            />
          </View>
        )}
        {user && access?.userId === user.id && access.salons.length > 0 && (
          <View
            style={{ display: access.state === "ready" ? "flex" : "none" }}
            accessibilityElementsHidden={access.state !== "ready"}
            importantForAccessibility={
              access.state === "ready" ? "auto" : "no-hide-descendants"
            }
          >
            <TicketDesk
              key={JSON.stringify([user.id, access.version])}
              salons={access.salons}
              api={api}
              busy={busy || access.state !== "ready"}
              run={run}
            />
          </View>
        )}
        {!user ? (
          <>
            <OrzellBrand />
            <View style={styles.hero}>
              <Text style={styles.eyebrow}>SANA AİT BİR BAKIM YOLCULUĞU</Text>
              <Text style={styles.title}>İyi hissetmenin{"\n"}yeni yolu.</Text>
              <Text style={styles.body}>
                Güzellik, sağlık ve spor hizmetlerini keşfet. Randevularını ve
                bakım geçmişini tek yerden takip et.
              </Text>
            </View>
            <View style={styles.card}>
              <View style={styles.segmented}>
                {(
                  [
                    ["login", "Giriş yap"],
                    ["register", "Hesap oluştur"],
                  ] as const
                ).map(([value, label]) => (
                  <Pressable
                    key={value}
                    accessibilityRole="button"
                    accessibilityLabel={`${label} ekranı`}
                    accessibilityState={{ selected: authMode === value }}
                    disabled={busy}
                    onPress={() => {
                      if (value !== authMode) setPassword("");
                      setAuthMode(value);
                      setNotice("");
                    }}
                    style={[
                      styles.segment,
                      authMode === value && styles.segmentActive,
                    ]}
                  >
                    <Text
                      style={
                        authMode === value
                          ? styles.segmentTextActive
                          : styles.small
                      }
                    >
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
              <Text style={styles.heading}>
                {authMode === "login"
                  ? "Yeniden merhaba"
                  : "ORZELL'e hoş geldin"}
              </Text>
              <Text style={styles.body}>
                {authMode === "login"
                  ? "Bakım yolculuğuna kaldığın yerden devam et."
                  : "Kendi bakım yolculuğunu oluşturmaya başla."}
              </Text>
              <Text style={styles.fieldLabel}>E-posta</Text>
              <TextInput
                accessibilityLabel="E-posta"
                keyboardType="email-address"
                autoComplete="email"
                autoCorrect={false}
                autoCapitalize="none"
                value={email}
                onChangeText={setEmail}
                editable={!busy}
                placeholder="E-posta adresin"
                placeholderTextColor={palette.muted}
                style={styles.input}
                maxLength={254}
              />
              <Text style={styles.fieldLabel}>Parola</Text>
              {input("Parola", password, setPassword, true)}
              {authMode === "register" && (
                <Text style={styles.small}>
                  Güçlü bir parola seç: en az 12 karakter.
                </Text>
              )}
              {notice ? (
                <Text accessibilityRole="alert" style={styles.notice}>
                  {notice}
                </Text>
              ) : null}
              {button(
                authMode === "login" ? "Giriş yap" : "Hesap oluştur",
                () => authenticate(authMode),
              )}
              {busy && (
                <ActivityIndicator
                  color={palette.lavender}
                  accessibilityLabel="Giriş yapılıyor"
                />
              )}
            </View>
            {policyNavigation}
            <Text style={styles.footerNote}>
              Güzelliğin, bakımın ve sana iyi gelen deneyimlerin buluştuğu yer.
            </Text>
          </>
        ) : (
          <>
            {(busy || loading) && (
              <ActivityIndicator
                color={palette.lavender}
                accessibilityLabel="Yükleniyor"
              />
            )}
            {notice ? (
              <Text accessibilityRole="alert" style={styles.notice}>
                {notice}
              </Text>
            ) : null}
            {user.role === "CUSTOMER" && mode === "customer" && (
              <CheckoutInbox
                key={user.id}
                owner={user.id}
                api={api}
                recovery={pickupRecovery}
                revision={checkoutRevision}
                showCheck={screen === "bookings"}
                busy={busy}
                run={run}
              />
            )}
            {readFailure === screen && !loading && (
              <View style={styles.card}>
                <Text style={styles.heading}>Bilgiler güncellenemedi</Text>
                <Text style={styles.body}>
                  Bağlantını kontrol et. Yalnızca bu ekranın bilgileri yeniden
                  alınacak.
                </Text>
                {button(
                  "Tekrar yükle",
                  async () => {
                    setNotice("");
                    setRefresh((v) => v + 1);
                  },
                  true,
                )}
              </View>
            )}
            {mode === "customer" && screen === "discover" && (
              <>
                {!catalog ? (
                  <>
                    <View style={styles.hero}>
                      {user.role === "CUSTOMER" && (
                        <View style={!home ? { display: "none" } : undefined}>
                          <CustomerHome
                            area={{
                              page: area,
                              find: (city, district) =>
                                void run(async () => {
                                  const epoch = ++regionalEpoch.current;
                                  setArea(undefined);
                                  const result =
                                    await api.request<DiscoverySearchResponse>(
                                      localQuery(city, district),
                                    );
                                  if (epoch === regionalEpoch.current)
                                    setArea(
                                      localPage({ city, district }, result),
                                    );
                                }),
                              open: (item) =>
                                void run(async () => {
                                  await choose({ id: item.businessId });
                                  setAreaVenue(item);
                                }),
                            }}
                            key={user.id}
                            api={api}
                            actor={user.id}
                            busy={busy}
                            onSector={(index) => {
                              openDock("discover");
                              setDiscoveryMode("service");
                              setSector(index);
                            }}
                            onMap={() => {
                              openDock("discover");
                              setMapMode(true);
                              setDiscoveryMode("business");
                              setDiscoveryCategory(null);
                              setDiscoveryQuery("");
                              clearDiscoveryResults();
                              // The area was explicitly chosen by the customer.
                              // Its published results can open immediately; no
                              // second search or location permission is needed.
                              if (area) {
                                setRegionSearch({
                                  city: area.city,
                                  district: area.district,
                                });
                                setMatches(area.items);
                                setDiscoveryCursor(area.nextCursor);
                                setSearched(true);
                              }
                            }}
                            onOpen={openDock}
                            onBook={openSharedBooking}
                          />
                        </View>
                      )}
                      {(user.role !== "CUSTOMER" || !home) && (
                        <Text style={styles.title}>
                          {mapMode ? "Haritada keşfet" : "Hizmetleri keşfet"}
                        </Text>
                      )}
                    </View>
                    {(!home || user.role !== "CUSTOMER") && (
                      <>
                        {discoveryMode === "smart" && (
                          <Text style={styles.body}>
                            Aradığın hizmeti yaz. Şehir ve doğrulanmış işletme
                            filtreleriyle sonuçları daraltabilirsin.
                          </Text>
                        )}
                        {mapMode && !searched && (
                          <Text style={styles.body}>
                            Bir işletme ya da hizmet ara; yayınlanmış konumu
                            olan sonuçları haritada gör.
                          </Text>
                        )}
                        {compactMapSearch && (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={
                              mapSearchOpen
                                ? "Aramayı kapat"
                                : "Aramayı düzenle"
                            }
                            accessibilityState={{
                              expanded: mapSearchOpen,
                              disabled: busy,
                            }}
                            disabled={busy}
                            onPress={() => setMapSearchOpen((open) => !open)}
                            style={styles.mapSearchToggle}
                          >
                            <StudioIcon name="discover" size={19} />
                            <View style={styles.grow}>
                              <Text numberOfLines={1} style={styles.heading}>
                                {(regionSearch &&
                                  [regionSearch.district, regionSearch.city]
                                    .filter(Boolean)
                                    .join(" · ")) ||
                                  discoveryQuery.trim() ||
                                  discoveryCategory?.label ||
                                  discoveryModes[discoveryMode].label}
                              </Text>
                              <Text style={styles.small}>
                                {mapSearchOpen
                                  ? "Aramayı kapat"
                                  : "Aramayı düzenle"}
                              </Text>
                            </View>
                            <Text style={styles.arrow}>
                              {mapSearchOpen ? "−" : "›"}
                            </Text>
                          </Pressable>
                        )}
                        <View
                          accessibilityElementsHidden={searchCardHidden}
                          importantForAccessibility={
                            searchCardHidden ? "no-hide-descendants" : "auto"
                          }
                          style={[
                            styles.searchCard,
                            searchCardHidden && { display: "none" },
                          ]}
                        >
                          <View style={styles.row}>
                            {(
                              Object.keys(discoveryModes) as DiscoveryMode[]
                            ).map((mode) => (
                              <Pressable
                                key={mode}
                                accessibilityRole="button"
                                accessibilityState={{
                                  selected: mode === discoveryMode,
                                }}
                                disabled={busy}
                                style={[
                                  styles.choice,
                                  mode === discoveryMode &&
                                    styles.choiceSelected,
                                ]}
                                onPress={() => {
                                  setSector(undefined);
                                  setDiscoveryMode(mode);
                                  setDiscoveryCategory(null);
                                  clearDiscoveryResults();
                                }}
                              >
                                <Text>{discoveryModes[mode].label}</Text>
                              </Pressable>
                            ))}
                          </View>
                          <TextInput
                            accessibilityLabel={
                              discoveryMode === "smart"
                                ? "Eşleştirilecek hizmet"
                                : discoveryModes[discoveryMode].label + " ara"
                            }
                            placeholder={
                              discoveryMode === "smart"
                                ? "Hizmet adı"
                                : discoveryModes[discoveryMode].label + " adı"
                            }
                            placeholderTextColor={palette.muted}
                            value={discoveryQuery}
                            onChangeText={(value) => {
                              setDiscoveryQuery(value);
                              clearDiscoveryResults();
                            }}
                            editable={!busy}
                            style={styles.searchInput}
                            maxLength={120}
                            returnKeyType="search"
                            onSubmitEditing={() => void run(() => search())}
                          />
                          {discoveryMode === "smart" && (
                            <>
                              <TextInput
                                accessibilityLabel="Şehir"
                                placeholder="Şehir (isteğe bağlı)"
                                placeholderTextColor={palette.muted}
                                value={matchCity}
                                editable={!busy}
                                maxLength={100}
                                style={styles.searchInput}
                                onChangeText={(value) => {
                                  setMatchCity(value);
                                  clearDiscoveryResults();
                                }}
                              />
                              <Pressable
                                accessibilityRole="checkbox"
                                accessibilityState={{
                                  checked: verifiedMatchesOnly,
                                }}
                                disabled={busy}
                                style={[
                                  styles.choice,
                                  verifiedMatchesOnly && styles.choiceSelected,
                                ]}
                                onPress={() => {
                                  setVerifiedMatchesOnly((value) => !value);
                                  clearDiscoveryResults();
                                }}
                              >
                                <Text>Yalnızca doğrulanmış işletmeler</Text>
                              </Pressable>
                            </>
                          )}
                          {button(
                            discoveryMode === "smart"
                              ? "Eşleştir"
                              : discoveryCategory && !discoveryQuery.trim()
                                ? "Hizmetleri göster"
                                : "Ara",
                            () => search(),
                          )}
                          {discoveryMode === "service" && (
                            <DiscoveryCategories
                              initialSector={sector}
                              autoOpen={
                                (exploring || home) &&
                                !searched &&
                                !discoveryQuery.trim() &&
                                !discoveryCategory
                              }
                              api={api}
                              busy={busy}
                              run={run}
                              filter={discoveryCategory}
                              onChoose={async (category) => {
                                setDiscoveryCategory(category);
                                setDiscoveryQuery("");
                                await search(undefined, category);
                              }}
                              onClear={() => {
                                setDiscoveryCategory(null);
                                clearDiscoveryResults();
                              }}
                            />
                          )}
                        </View>
                        {!searched && (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Fotoğraflı danışmanlık"
                            disabled={busy}
                            onPress={() => navigate("consultation")}
                            style={styles.featureCard}
                          >
                            <StudioIcon name="spark" />
                            <View style={styles.grow}>
                              <Text style={styles.heading}>
                                Görünümüne birlikte bakalım
                              </Text>
                              <Text style={styles.body}>
                                Fotoğraflı danışmanlık ve sana uygun hizmetler.
                              </Text>
                            </View>
                            <Text style={styles.arrow}>›</Text>
                          </Pressable>
                        )}
                        {searched && (
                          <View style={styles.row}>
                            <Text style={[styles.heading, styles.grow]}>
                              {regionSearch
                                ? [regionSearch.district, regionSearch.city]
                                    .filter(Boolean)
                                    .join(" · ")
                                : "Arama sonuçları"}
                            </Text>
                            {([false, true] as const).map((map) => (
                              <Pressable
                                key={String(map)}
                                accessibilityRole="button"
                                accessibilityState={{
                                  selected: map === mapMode,
                                }}
                                disabled={busy}
                                onPress={() => {
                                  setMapMode(map);
                                  setMapSearchOpen(false);
                                }}
                                style={[
                                  styles.choice,
                                  map === mapMode && styles.choiceSelected,
                                ]}
                              >
                                <Text>{map ? "Harita" : "Liste"}</Text>
                              </Pressable>
                            ))}
                          </View>
                        )}
                      </>
                    )}
                    {searched && !matches.length && (
                      <View style={styles.empty}>
                        <Text style={styles.heading}>
                          Henüz sonuç bulamadık
                        </Text>
                        <Text style={styles.body}>
                          {regionSearch
                            ? "Başka bir bölge seç veya işletme adıyla ara."
                            : "Başka bir adla aramayı deneyebilirsin."}
                        </Text>
                      </View>
                    )}
                    {searched &&
                      discoveryMode === "smart" &&
                      discoveryQuery.trim().length >= 2 &&
                      !matches.length &&
                      user.role === "CUSTOMER" && (
                        <View style={styles.card}>
                          <CustomerDemandRequests
                            key={user.id}
                            api={api}
                            busy={busy}
                            run={run}
                            onCheck={checkSavedDemand}
                            initialService={discoveryQuery}
                            initialCity={matchCity}
                          />
                        </View>
                      )}
                    {mapMode &&
                      searched &&
                      matches.length > 0 &&
                      (matches.some((item) => !!item.point) ? (
                        <DiscoveryMap
                          items={matches}
                          busy={busy}
                          open={(id) => void run(() => choose({ id }))}
                        />
                      ) : (
                        <Text style={styles.body}>
                          Bu sonuçlarda yayınlanmış harita konumu yok.
                          İşletmeleri liste olarak inceleyebilirsin.
                        </Text>
                      ))}
                    {(!mapMode || !matches.some((item) => !!item.point)) &&
                      matches.map((item) => (
                        <View key={item.businessId} style={styles.card}>
                          <PublishedCover
                            uri={item.cover}
                            name={item.name}
                            ratio={2.4}
                            fallback={
                              item.cover ? (
                                <StudioIcon name="workspace" size={24} />
                              ) : null
                            }
                          />
                          <View style={styles.row}>
                            {!item.cover && (
                              <View style={styles.avatar}>
                                <Text style={styles.avatarText}>
                                  {item.name
                                    .trim()
                                    .slice(0, 2)
                                    .toLocaleUpperCase("tr")}
                                </Text>
                              </View>
                            )}
                            <View style={styles.grow}>
                              <Text style={styles.heading}>{item.name}</Text>
                              <Text style={styles.small}>
                                {[item.district, item.city]
                                  .filter(Boolean)
                                  .join(" · ") || "Konum belirtilmemiş"}
                              </Text>
                              {item.verified && (
                                <Text style={styles.badge}>
                                  Doğrulanmış işletme
                                </Text>
                              )}
                            </View>
                          </View>
                          {item.description && (
                            <Text style={styles.body} numberOfLines={3}>
                              {item.description}
                            </Text>
                          )}
                          {item.city?.trim() &&
                            button(
                              "Google Haritalar’da ara ↗",
                              async () => {
                                const query = [
                                  item.name,
                                  item.district,
                                  item.city,
                                ]
                                  .filter(Boolean)
                                  .join(", ");
                                await Linking.openURL(
                                  "https://www.google.com/maps/search/?api=1&query=" +
                                    encodeURIComponent(query),
                                );
                              },
                              true,
                            )}
                          {(discoveryMode === "service" ||
                            discoveryMode === "smart") &&
                            item.services.map((service) => (
                              <View key={service.id}>
                                {button(
                                  `${service.name} · ${formatPrice(service.price, service.currency)}`,
                                  async () => {
                                    if (discoveryMode === "smart")
                                      return openPublishedService(
                                        {
                                          businessId: item.businessId,
                                          serviceId: service.id,
                                        },
                                        () =>
                                          serviceMatch.readMatchPublication(
                                            api,
                                            {
                                              ...item,
                                              services: [...item.services],
                                            },
                                            service.id,
                                            { city: matchCity },
                                          ),
                                        undefined,
                                        matchCity.trim(),
                                      );
                                    await choose(
                                      { id: item.businessId },
                                      service.id,
                                    );
                                  },
                                  true,
                                )}
                              </View>
                            ))}
                          {item.professionals.length > 0 && (
                            <Text style={styles.heading}>Uzmanlar</Text>
                          )}
                          {item.professionals.map((expert) => (
                            <View key={expert.id}>
                              <ExpertPortfolio
                                links={expert.portfolioLinks}
                                name={expert.displayName}
                                refresh={async () => {
                                  const current = await api.request<MvpCatalog>(
                                    "/mvp/v1/catalog/" +
                                      encodeURIComponent(item.businessId),
                                  );
                                  if (current.id !== item.businessId)
                                    throw new Error("Portfolio scope");
                                  return current.staff.find(
                                    (person) => person.id === expert.id,
                                  )?.portfolioLinks;
                                }}
                              />
                              {expert.title && (
                                <Text style={styles.small}>{expert.title}</Text>
                              )}
                              {expert.staffRating && (
                                <Text style={styles.small}>
                                  {customerPanel.staffRatingLabel(
                                    expert.staffRating,
                                  )}
                                </Text>
                              )}
                              {button(
                                expert.displayName,
                                () =>
                                  choose(
                                    { id: item.businessId },
                                    undefined,
                                    expert.id,
                                  ),
                                true,
                              )}
                            </View>
                          ))}
                          {button(`${item.name} hizmetlerini gör`, () =>
                            choose({ id: item.businessId }),
                          )}
                          {googleScore(item.googleRating)}
                          <PublicContentReport
                            api={api}
                            businessId={item.businessId}
                            hasRatings={Boolean(item.rating)}
                            busy={busy}
                            run={run}
                          />
                        </View>
                      ))}
                    {discoveryCursor &&
                      button(
                        "Daha fazla sonuç göster",
                        () => search(discoveryCursor),
                        true,
                      )}
                  </>
                ) : (
                  <>
                    {button(
                      areaVenue ? "Bölgeme dön" : "Aramaya dön",
                      async () => {
                        setCatalog(null);
                        setPendingSlot(null);
                        setAvailabilityNotice("");
                        setSlots([]);
                      },
                      true,
                    )}
                    <View style={styles.hero}>
                      <StorefrontHeader
                        api={api}
                        key={catalog.id}
                        catalog={catalog}
                        venue={venue}
                        reviews={
                          venue ? (
                            <>
                              {googleScore(venue.googleRating)}
                              <PublicContentReport
                                api={api}
                                businessId={catalog.id}
                                hasRatings={Boolean(venue.rating)}
                                busy={busy}
                                run={run}
                              />
                            </>
                          ) : undefined
                        }
                        busy={busy}
                        onChooseExpert={
                          !selectedService
                            ? (id) =>
                                void run(() =>
                                  choose({ id: catalog.id }, undefined, id),
                                )
                            : undefined
                        }
                      />
                    </View>
                    <StorefrontSections
                      key={catalog.id}
                      busy={busy}
                      products={
                        catalog.inventoryAvailable ? (
                          <View style={styles.card}>
                            <PublicProducts
                              onCheckoutSettled={() =>
                                recheckCheckout((n) => n + 1)
                              }
                              recovery={pickupRecovery.forShop(
                                user.id,
                                catalog.id,
                              )}
                              appointmentProducts={products}
                              reviewed={productReview}
                              onProducts={(items) => {
                                setProductReview((old) =>
                                  productOrders.reviewProducts(
                                    products,
                                    old,
                                    items,
                                  ),
                                );
                              }}
                              currency={selectedService?.currency}
                              add={
                                selectedService
                                  ? (item) => {
                                      const current = products.find(
                                        (x) => x.productId === item.id,
                                      );
                                      if (
                                        (current &&
                                          (productOrders.productChange(
                                            current,
                                            productReview,
                                          ) ||
                                            productOrders.productChange(
                                              current,
                                              [item],
                                            ))) ||
                                        (!current && products.length >= 20) ||
                                        current?.quantity === 99
                                      ) {
                                        setNotice(
                                          "Ürün fiyatını veya sepet miktarını kontrol et.",
                                        );
                                        return;
                                      }
                                      setProductReview((old) =>
                                        old.filter((p) => p.id !== item.id),
                                      );
                                      setProducts(
                                        current
                                          ? products.map((p) =>
                                              p === current
                                                ? {
                                                    ...p,
                                                    quantity: p.quantity + 1,
                                                  }
                                                : p,
                                            )
                                          : [
                                              ...products,
                                              {
                                                productId: item.id,
                                                publicThumbnail:
                                                  item.publicThumbnail,
                                                quantity: 1,
                                                name: item.name,
                                                ...productOrders.productVariantSelection(
                                                  item,
                                                ),
                                                price: item.price,
                                                currency: item.currency,
                                              },
                                            ],
                                      );
                                    }
                                  : undefined
                              }
                              key={JSON.stringify([user.id, catalog.id])}
                              api={api}
                              businessId={catalog.id}
                              busy={busy}
                              run={run}
                            />
                          </View>
                        ) : undefined
                      }
                      services={
                        <>
                          <View style={styles.card}>
                            <Text
                              accessibilityRole="header"
                              style={styles.heading}
                            >
                              Hizmet seç
                            </Text>
                            {!selectedService &&
                              preferredStaffId &&
                              catalog.staff.some(
                                (person) => person.id === preferredStaffId,
                              ) && (
                                <View style={styles.row}>
                                  <Text style={[styles.body, styles.grow]}>
                                    {
                                      catalog.staff.find(
                                        (person) =>
                                          person.id === preferredStaffId,
                                      )?.displayName
                                    }{" "}
                                    · uzmanın hizmetleri
                                  </Text>
                                  <Pressable
                                    accessibilityRole="button"
                                    disabled={busy}
                                    onPress={() => setPreferredStaffId("")}
                                    style={styles.choice}
                                  >
                                    <Text>Tümü</Text>
                                  </Pressable>
                                </View>
                              )}
                            {!catalog.services.length && (
                              <Text style={styles.body}>
                                Bu işletmenin henüz rezervasyona açık hizmeti
                                yok.
                              </Text>
                            )}
                            {selectedService && (
                              <View style={styles.card}>
                                <Text
                                  accessibilityRole="header"
                                  style={styles.heading}
                                >
                                  Randevu sepeti
                                </Text>
                                {staffId && (
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      gap: 8,
                                      alignItems: "center",
                                      marginVertical: 8,
                                    }}
                                  >
                                    <StudioIcon name="account" size={17} />
                                    <Text
                                      style={{
                                        color: palette.lavender,
                                        fontWeight: "600",
                                      }}
                                    >
                                      {
                                        basketStaff.find(
                                          (person) => person.id === staffId,
                                        )?.displayName
                                      }
                                    </Text>
                                  </View>
                                )}
                                {serviceBasket.map((s, index) => (
                                  <View key={s.id}>
                                    <View
                                      style={{
                                        flexDirection: "row",
                                        alignItems: "center",
                                        paddingVertical: 7,
                                        borderTopWidth: 1,
                                        borderColor: palette.border,
                                      }}
                                    >
                                      <ServicePhoto
                                        thumbnail
                                        name={s.name}
                                        url={s.catalogPhotoUrl}
                                        fallback={
                                          <View style={{ width: 36 }}>
                                            <StudioIcon
                                              name="service"
                                              size={20}
                                            />
                                          </View>
                                        }
                                      />
                                      <View style={{ flex: 1, gap: 4 }}>
                                        <Text style={{ fontWeight: "600" }}>
                                          {basketServiceLabel(s)}
                                        </Text>
                                        <Text style={styles.small}>
                                          {s.durationMinutes} dk ·{" "}
                                          {catalogLines[index]?.price
                                            ? formatPrice(
                                                catalogLines[index]!.price,
                                                s.currency,
                                              )
                                            : "Adedi kontrol et"}
                                        </Text>
                                      </View>
                                      {s.id !== serviceId && (
                                        <Pressable
                                          disabled={busy}
                                          accessibilityRole="button"
                                          accessibilityLabel={
                                            basketServiceLabel(s) +
                                            " hizmetini çıkar"
                                          }
                                          style={{
                                            width: 44,
                                            height: 44,
                                            alignItems: "center",
                                            justifyContent: "center",
                                          }}
                                          onPress={() => {
                                            setServiceCounts((old) => ({
                                              ...old,
                                              ["id:" + s.id]: "1",
                                            }));
                                            setAvailabilityNotice("");
                                            setExtraIds(
                                              extraIds.filter(
                                                (id) => id !== s.id,
                                              ),
                                            );
                                            setSlots([]);
                                            setPendingSlot(null);
                                            setEmptyQuote("");
                                          }}
                                        >
                                          <StudioIcon name="close" size={16} />
                                        </Pressable>
                                      )}
                                    </View>
                                    {bookingBasket.perUnit(s.measure) && (
                                      <ServiceUnits
                                        service={s}
                                        value={unitText(s)}
                                        busy={busy}
                                        change={(value) => {
                                          setServiceCounts((old) => ({
                                            ...old,
                                            ["id:" + s.id]: value,
                                          }));
                                          setSlots([]);
                                          setPendingSlot(null);
                                          setAvailabilityNotice("");
                                          setEmptyQuote("");
                                        }}
                                      />
                                    )}
                                  </View>
                                ))}
                                {products.map((line) => {
                                  const changed = productOrders.productChange(
                                    line,
                                    productReview,
                                  );
                                  if (!changed) return null;
                                  return (
                                    <View
                                      key={"change-" + line.productId}
                                      style={{
                                        marginVertical: 6,
                                        padding: 14,
                                        borderRadius: 16,
                                        gap: 8,
                                        backgroundColor: palette.raised,
                                      }}
                                    >
                                      <Text
                                        accessibilityRole="alert"
                                        style={{
                                          color: palette.lavender,
                                          fontWeight: "600",
                                        }}
                                      >
                                        {changed === "unavailable"
                                          ? "Ürün alınamıyor"
                                          : "Birim fiyatı değişti"}
                                      </Text>
                                      <View
                                        style={{
                                          flexDirection: "row",
                                          alignItems: "center",
                                          gap: 10,
                                        }}
                                      >
                                        <ProductPicture
                                          value={line.publicThumbnail}
                                          size={48}
                                        />
                                        <Text
                                          style={[styles.body, { flex: 1 }]}
                                        >
                                          {line.name}
                                          {line.variantLabel
                                            ? " · " + line.variantLabel
                                            : ""}
                                          {changed === "unavailable"
                                            ? " · " + line.quantity + " adet"
                                            : ""}
                                        </Text>
                                      </View>
                                      {changed !== "unavailable" && (
                                        <View
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "center",
                                            flexWrap: "wrap",
                                            gap: 10,
                                          }}
                                        >
                                          <Text
                                            style={{
                                              color: palette.muted,
                                              textDecorationLine:
                                                "line-through",
                                            }}
                                          >
                                            {formatPrice(
                                              line.price,
                                              line.currency,
                                            )}
                                          </Text>
                                          <Text
                                            style={{
                                              fontSize: 19,
                                              fontWeight: "600",
                                            }}
                                          >
                                            {formatPrice(
                                              changed.price,
                                              changed.currency,
                                            )}
                                          </Text>
                                          {line.quantity > 1 && (
                                            <Text style={styles.small}>
                                              {line.quantity} adet ·{" "}
                                              {formatPrice(
                                                bookingBasket.total(
                                                  [
                                                    {
                                                      ...line,
                                                      price: changed.price,
                                                    },
                                                  ],
                                                  line.currency,
                                                ),
                                                line.currency,
                                              )}
                                            </Text>
                                          )}
                                        </View>
                                      )}
                                      {changed !== "unavailable" &&
                                        button(
                                          "Yeni fiyatı kabul et",
                                          async () => {
                                            setProducts((old) =>
                                              old.map((p) =>
                                                p.productId !== line.productId
                                                  ? p
                                                  : {
                                                      ...p,
                                                      name: changed.name,
                                                      price: changed.price,
                                                      publicThumbnail:
                                                        changed.publicThumbnail,
                                                    },
                                              ),
                                            );
                                            setProductReview((old) =>
                                              old.filter(
                                                (p) => p.id !== line.productId,
                                              ),
                                            );
                                          },
                                        )}
                                      {button(
                                        "Ürünü çıkar",
                                        async () => {
                                          setProducts((old) =>
                                            old.filter(
                                              (p) =>
                                                p.productId !== line.productId,
                                            ),
                                          );
                                          setProductReview((old) =>
                                            old.filter(
                                              (p) => p.id !== line.productId,
                                            ),
                                          );
                                        },
                                        true,
                                      )}
                                    </View>
                                  );
                                })}
                                {products
                                  .filter(
                                    (p) =>
                                      !productOrders.productChange(
                                        p,
                                        productReview,
                                      ),
                                  )
                                  .map((p) => (
                                    <View
                                      key={p.productId}
                                      style={{
                                        borderTopWidth: 1,
                                        borderColor: palette.border,
                                        flexDirection: "row",
                                        gap: 6,
                                        alignItems: "center",
                                        paddingVertical: 8,
                                      }}
                                    >
                                      <ProductPicture
                                        value={p.publicThumbnail}
                                        size={48}
                                      />
                                      <View style={{ flex: 1, marginLeft: 8 }}>
                                        <Text style={{ fontWeight: "600" }}>
                                          {p.name}
                                        </Text>
                                        <Text style={styles.small}>
                                          {formatPrice(
                                            bookingBasket.total(
                                              [p],
                                              p.currency,
                                            ),
                                            p.currency,
                                          )}
                                        </Text>
                                      </View>
                                      {([-1, 1] as const).map((delta) => (
                                        <View
                                          key={delta}
                                          style={{
                                            flexDirection: "row",
                                            alignItems: "center",
                                          }}
                                        >
                                          {delta === 1 && (
                                            <Text>{p.quantity}</Text>
                                          )}
                                          <Pressable
                                            accessibilityRole="button"
                                            accessibilityLabel={
                                              p.name +
                                              (delta === 1 ? " + 1" : " − 1")
                                            }
                                            disabled={
                                              busy ||
                                              (delta === 1 &&
                                                (p.quantity === 99 ||
                                                  !!productOrders.productChange(
                                                    p,
                                                    productReview,
                                                  )))
                                            }
                                            style={{
                                              width: 44,
                                              height: 44,
                                              justifyContent: "center",
                                              alignItems: "center",
                                            }}
                                            onPress={() => {
                                              setProducts((old) =>
                                                old
                                                  .map((x) =>
                                                    x.productId === p.productId
                                                      ? {
                                                          ...x,
                                                          quantity: Math.min(
                                                            99,
                                                            x.quantity + delta,
                                                          ),
                                                        }
                                                      : x,
                                                  )
                                                  .filter(
                                                    (x) => x.quantity > 0,
                                                  ),
                                              );
                                            }}
                                          >
                                            <Text
                                              style={{
                                                fontSize: 22,
                                                color: palette.lavender,
                                              }}
                                            >
                                              {delta === 1 ? "+" : "−"}
                                            </Text>
                                          </Pressable>
                                        </View>
                                      ))}
                                    </View>
                                  ))}
                                {products.length > 0 &&
                                  !invalidUnits &&
                                  !productConflict && (
                                    <Text style={styles.small}>
                                      Hizmetler{" "}
                                      {formatPrice(
                                        bookingBasket.total(
                                          catalogLines,
                                          selectedService.currency,
                                        ),
                                        selectedService.currency,
                                      )}{" "}
                                      · Ürünler{" "}
                                      {formatPrice(
                                        bookingBasket.total(
                                          products,
                                          selectedService.currency,
                                        ),
                                        selectedService.currency,
                                      )}
                                    </Text>
                                  )}
                                <View
                                  style={{
                                    flexDirection: "row",
                                    flexWrap: "wrap",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    gap: 6,
                                    marginVertical: 8,
                                  }}
                                >
                                  <Text style={styles.body}>
                                    {productConflict
                                      ? "Sepet güncellenmeli"
                                      : "Katalog toplamı"}
                                  </Text>
                                  <Text style={styles.price}>
                                    {!productConflict && (
                                      <>
                                        {invalidUnits
                                          ? "Adet veya tutarı kontrol et"
                                          : formatPrice(
                                              bookingBasket.total(
                                                [...catalogLines, ...products],
                                                selectedService.currency,
                                              ),
                                              selectedService.currency,
                                            )}{" "}
                                        ·{" "}
                                      </>
                                    )}
                                    {serviceBasket.reduce(
                                      (n, s) => n + s.durationMinutes,
                                      0,
                                    )}{" "}
                                    dk
                                  </Text>
                                </View>
                                <Text style={styles.small}>
                                  Kesin tutar ve süre seçilen uzmana göre
                                  değişebilir.
                                  {products.length > 0
                                    ? " Ürünler teslimde ayrıca ödenir."
                                    : ""}
                                </Text>
                                {(adding || extras.length > 0) &&
                                  button(
                                    adding
                                      ? "Eklemeden vazgeç"
                                      : "Başka hizmet ekle",
                                    async () => setAdding(!adding),
                                    true,
                                  )}
                                {adding && (
                                  <Text style={styles.badge}>
                                    {extras.length
                                      ? "Ek hizmet seç"
                                      : "Bu uzman ve şube için başka hizmet yok."}
                                  </Text>
                                )}
                                {button(
                                  extraIds.length ||
                                    products.length ||
                                    serviceQuantities
                                    ? "Sepeti temizle ve hizmeti değiştir"
                                    : "Hizmeti değiştir",
                                  async () => {
                                    resetBasket();
                                    setServiceId("");
                                    setSlots([]);
                                    setPendingSlot(null);
                                  },
                                  true,
                                )}
                              </View>
                            )}
                            {(!selectedService ||
                              (adding && extras.length > 0)) && (
                              <ServiceMenu
                                key={catalog.id}
                                services={
                                  adding && selectedService
                                    ? extras
                                    : !selectedService && preferredStaffId
                                      ? catalog.services.filter((item) =>
                                          catalog.staff.some(
                                            (person) =>
                                              person.id === preferredStaffId &&
                                              person.services.some(
                                                (link) =>
                                                  link.serviceId === item.id,
                                              ),
                                          ),
                                        )
                                      : catalog.services
                                }
                                selected={serviceId}
                                busy={busy}
                                onSelect={(service) => {
                                  if (adding && selectedService) {
                                    if (
                                      service.currency !==
                                        selectedService.currency ||
                                      service.id === serviceId ||
                                      extraIds.includes(service.id)
                                    ) {
                                      setNotice(
                                        "Aynı para biriminde farklı bir hizmet seç.",
                                      );
                                      return;
                                    }
                                    const ids = [...extraIds, service.id];
                                    if (ids.length > 3) return;
                                    const eligible = staffForBooking(
                                      catalog,
                                      serviceId,
                                      locationId,
                                    ).filter((s) =>
                                      ids.every((id) =>
                                        s.services.some(
                                          (x) => x.serviceId === id,
                                        ),
                                      ),
                                    );
                                    if (
                                      !eligible.length ||
                                      (basketPreference &&
                                        !eligible.some(
                                          (s) => s.id === basketPreference,
                                        ))
                                    ) {
                                      setNotice(
                                        "Bu hizmetler için ortak uzman yok. Şubeyi veya hizmeti değiştir.",
                                      );
                                      return;
                                    }
                                    setAvailabilityNotice("");
                                    setExtraIds(ids);
                                    setAdding(false);
                                    setStaffId(
                                      basketPreference ||
                                        (eligible.length === 1
                                          ? eligible[0]!.id
                                          : ""),
                                    );
                                    setSlots([]);
                                    setPendingSlot(null);
                                    setAvailabilityNotice("");
                                    return;
                                  }
                                  resetBasket();
                                  setServiceId(service.id);
                                  const scope = locationId
                                    ? {
                                        ...catalog,
                                        locations: catalog.locations.filter(
                                          (location) =>
                                            location.id === locationId,
                                        ),
                                      }
                                    : catalog;
                                  const selection = initialBookingSelection(
                                    scope,
                                    service.id,
                                    preferredStaffId,
                                  );
                                  setLocationId(selection.locationId);
                                  setStaffId(selection.staffId);
                                  setAvailabilityNotice("");
                                  setSlots([]);
                                  setPendingSlot(null);
                                  if (
                                    selection.staffId &&
                                    !bookingBasket.perUnit(service.measure)
                                  ) {
                                    void run(() =>
                                      loadQuotedSlots(catalog, {
                                        ...selection,
                                        serviceId: service.id,
                                        date,
                                      }),
                                    );
                                  }
                                }}
                              />
                            )}
                          </View>
                          {serviceId && (
                            <View style={styles.card}>
                              <Text
                                accessibilityRole="header"
                                style={styles.heading}
                              >
                                Şube ve uzman
                              </Text>
                              {catalog.locations.map((location) =>
                                button(
                                  `${locationLabel(location, catalog.locations)}${locationId === location.id ? " ✓" : ""}`,
                                  async () => {
                                    if (locationId === location.id) return;
                                    setLocationId(location.id);
                                    setStaffId(
                                      preferredStaffForBooking(
                                        catalog,
                                        serviceId,
                                        location.id,
                                        staffId || preferredStaffId,
                                        extraIds,
                                      ),
                                    );
                                    setAvailabilityNotice("");
                                    setSlots([]);
                                    setPendingSlot(null);
                                  },
                                  locationId !== location.id,
                                ),
                              )}
                              {!locationId && (
                                <Text style={styles.small}>
                                  Önce şubeni seç.
                                </Text>
                              )}
                              {locationId &&
                                !basketStaff.length &&
                                (hasUnknownStaffLocations(
                                  catalog,
                                  serviceId,
                                ) ? (
                                  <>
                                    <Text style={styles.body}>
                                      Bu şube için profesyonel bilgileri
                                      doğrulanamadı. Bilgileri yenileyip yeniden
                                      seçim yapabilirsin.
                                    </Text>
                                    {button(
                                      "Hizmet ve şube bilgilerini yenile",
                                      async () => choose(catalog),
                                    )}
                                  </>
                                ) : (
                                  <Text style={styles.body}>
                                    Bu şubede seçtiğin hizmet için rezervasyona
                                    açık profesyonel yok. Başka bir şube
                                    seçebilirsin.
                                  </Text>
                                ))}
                              {locationId && basketStaff.length > 0 && (
                                <ExpertChoice
                                  key={JSON.stringify([
                                    catalog.id,
                                    serviceId,
                                    locationId,
                                    extraIds,
                                  ])}
                                  staff={basketStaff}
                                  active={staffId}
                                  busy={busy}
                                  choose={(id) => {
                                    if (id === staffId) return;
                                    setStaffId(id);
                                    setPreferredStaffId(id);
                                    setAvailabilityNotice("");
                                    setSlots([]);
                                    setPendingSlot(null);
                                    if (
                                      !invalidUnits &&
                                      !serviceBasket.some((s) =>
                                        bookingBasket.perUnit(s.measure),
                                      )
                                    ) {
                                      void run(() =>
                                        loadQuotedSlots(catalog, {
                                          serviceId,
                                          extra: extraIds,
                                          locationId,
                                          staffId: id,
                                          date,
                                        }),
                                      );
                                    }
                                  }}
                                  compare={
                                    extraIds.length
                                      ? undefined
                                      : async () =>
                                          readPublishedBooking(api, {
                                            businessId: catalog.id,
                                            serviceId,
                                          })
                                  }
                                  run={run}
                                />
                              )}
                            </View>
                          )}
                          {serviceId &&
                            locationId &&
                            basketStaff.length > 0 && (
                              <View style={styles.card}>
                                <Text
                                  accessibilityRole="header"
                                  style={styles.heading}
                                >
                                  Tarih ve saat
                                </Text>
                                <ScrollView
                                  horizontal
                                  showsHorizontalScrollIndicator={false}
                                  contentContainerStyle={styles.dateRow}
                                >
                                  {Array.from({ length: 7 }, (_, index) =>
                                    todayIso(index, catalog.timezone),
                                  ).map((value) => (
                                    <Pressable
                                      key={value}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Tarih seç: ${value}`}
                                      accessibilityState={{
                                        selected: date === value,
                                      }}
                                      disabled={busy}
                                      onPress={() => {
                                        setDate(value);
                                        setAvailabilityNotice("");
                                        setSlots([]);
                                        setPendingSlot(null);
                                      }}
                                      style={[
                                        styles.dateChip,
                                        date === value && styles.choiceSelected,
                                      ]}
                                    >
                                      <Text style={styles.fieldLabel}>
                                        {new Date(
                                          `${value}T12:00:00`,
                                        ).toLocaleDateString("tr-TR", {
                                          day: "numeric",
                                          month: "short",
                                        })}
                                      </Text>
                                      <Text style={styles.small}>
                                        {new Date(
                                          `${value}T12:00:00`,
                                        ).toLocaleDateString("tr-TR", {
                                          weekday: "short",
                                        })}
                                      </Text>
                                    </Pressable>
                                  ))}
                                </ScrollView>
                                {input(
                                  "Başka tarih (YYYY-MM-DD)",
                                  date,
                                  (value) => {
                                    setDate(value);
                                    setAvailabilityNotice("");
                                    setSlots([]);
                                    setPendingSlot(null);
                                  },
                                )}
                                {!invalidUnits &&
                                  !productConflict &&
                                  button("Müsait saatleri bul", () =>
                                    loadQuotedSlots(catalog, {
                                      serviceId,
                                      extra: extraIds,
                                      serviceQuantities,
                                      locationId,
                                      staffId,
                                      date,
                                    }),
                                  )}
                                {availabilityNotice ? (
                                  <Text
                                    accessibilityLiveRegion="polite"
                                    style={styles.notice}
                                  >
                                    {availabilityNotice}
                                  </Text>
                                ) : null}
                                {user.role === "CUSTOMER" &&
                                  availabilityNotice &&
                                  emptyQuote === quotedSelection &&
                                  selectedService &&
                                  (demandDraft === emptyQuote ? (
                                    <CustomerDemandRequests
                                      key={demandDraft}
                                      api={api}
                                      busy={busy}
                                      run={run}
                                      onCheck={checkSavedDemand}
                                      initialService={selectedService.name.slice(
                                        0,
                                        120,
                                      )}
                                      initialCity={catalog.locations
                                        .find(({ id }) => id === locationId)
                                        ?.city?.slice(0, 100)}
                                    />
                                  ) : (
                                    button(
                                      "Müsait saatler için hizmet talebi oluştur",
                                      async () => setDemandDraft(emptyQuote),
                                      true,
                                    )
                                  ))}
                                <View style={styles.row}>
                                  {slots.map((slot) => (
                                    <Pressable
                                      key={`${slot.startsAt}-${slot.staffId}`}
                                      accessibilityRole="button"
                                      accessibilityLabel={`Saat seç: ${dateLabel(slot.startsAt, catalog.timezone)}, ${formatPrice(slot.quote.price, slot.quote.currency)}`}
                                      accessibilityState={{
                                        selected: pendingSlot === slot,
                                      }}
                                      disabled={busy}
                                      onPress={() => {
                                        if (pendingSlot !== slot)
                                          setConsultationChoice(null);
                                        setPendingSlot(slot);
                                      }}
                                      style={[
                                        styles.timeChip,
                                        pendingSlot === slot &&
                                          styles.choiceSelected,
                                      ]}
                                    >
                                      <Text style={styles.fieldLabel}>
                                        {new Date(
                                          slot.startsAt,
                                        ).toLocaleTimeString("tr-TR", {
                                          timeZone: catalog.timezone,
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                      </Text>
                                    </Pressable>
                                  ))}
                                </View>
                              </View>
                            )}
                          {productConflict && selectedService && (
                            <View style={styles.confirmCard}>
                              <Text
                                accessibilityRole="alert"
                                style={styles.body}
                              >
                                Sepette fiyat veya stok değişti. Devam etmek
                                için ürünleri kontrol et.
                              </Text>
                              {button(
                                "Sepete dön",
                                async () =>
                                  workspaceScroll.current?.scrollTo({
                                    y: 0,
                                    animated: true,
                                  }),
                                true,
                              )}
                            </View>
                          )}
                          {pendingSlot &&
                            selectedService &&
                            !productConflict && (
                              <View style={styles.confirmCard}>
                                <Text
                                  accessibilityRole="header"
                                  style={styles.heading}
                                >
                                  Randevunu kontrol et
                                </Text>
                                <Text style={styles.body}>
                                  {serviceBasket
                                    .map(
                                      (s) =>
                                        basketServiceLabel(s) +
                                        (bookingBasket.perUnit(s.measure)
                                          ? " × " + unitText(s)
                                          : ""),
                                    )
                                    .join(" + ")}{" "}
                                  · {catalog.name}
                                </Text>
                                <Text style={styles.body}>
                                  {catalog.staff.find(
                                    (staff) => staff.id === pendingSlot.staffId,
                                  )?.displayName ??
                                    "Profesyonel bilgisi işletme tarafından doğrulanır"}
                                </Text>
                                <Text style={styles.fieldLabel}>
                                  {dateLabel(
                                    pendingSlot.startsAt,
                                    catalog.timezone,
                                  )}{" "}
                                  ·{" "}
                                  {(Date.parse(pendingSlot.endsAt) -
                                    Date.parse(pendingSlot.startsAt)) /
                                    60000}{" "}
                                  dakika
                                </Text>
                                <Text style={styles.price}>
                                  {formatPrice(
                                    pendingSlot.quote.price,
                                    pendingSlot.quote.currency,
                                  )}
                                </Text>
                                <Text style={styles.small}>
                                  {products.length > 0 &&
                                    "Ürün talebi · " +
                                      products
                                        .map((p) => p.name + " × " + p.quantity)
                                        .join(", ") +
                                      " · Teslimde ayrıca " +
                                      formatPrice(
                                        bookingBasket.total(
                                          products,
                                          pendingSlot.quote.currency,
                                        ),
                                        pendingSlot.quote.currency,
                                      ) +
                                      ". "}
                                  Şimdi ödeme alınmaz.
                                </Text>
                                {products.length > 0 && (
                                  <Text style={styles.price}>
                                    Tahmini toplam ·{" "}
                                    {formatPrice(
                                      bookingBasket.total(
                                        [
                                          {
                                            price: pendingSlot.quote.price,
                                            currency:
                                              pendingSlot.quote.currency,
                                          },
                                          ...products,
                                        ],
                                        pendingSlot.quote.currency,
                                      ),
                                      pendingSlot.quote.currency,
                                    )}
                                  </Text>
                                )}
                                {user.role === "CUSTOMER" && (
                                  <Pressable
                                    accessibilityRole="checkbox"
                                    accessibilityState={{
                                      checked: consultationRequested,
                                      disabled: busy,
                                    }}
                                    disabled={busy}
                                    style={[
                                      styles.timeChip,
                                      consultationRequested &&
                                        styles.choiceSelected,
                                    ]}
                                    onPress={() =>
                                      setConsultationChoice(
                                        consultationRequested
                                          ? null
                                          : {
                                              actorId: user.id,
                                              businessId: catalog.id,
                                              serviceId,
                                              locationId,
                                              slot: pendingSlot,
                                            },
                                      )
                                    }
                                  >
                                    <Text style={styles.fieldLabel}>
                                      {consultationRequested ? "✓ " : ""}İşlem
                                      öncesi uzman değerlendirmesi iste
                                    </Text>
                                    <Text style={styles.small}>
                                      Yalnız bu istek işletmeye iletilir.
                                      Fotoğraf veya AI raporu paylaşılmaz.
                                    </Text>
                                  </Pressable>
                                )}
                                {button("Randevuyu onayla", async () => {
                                  let created: MvpBooking & {
                                    customerNote?: string | null;
                                  };
                                  try {
                                    created = await api.request<
                                      MvpBooking & {
                                        customerNote?: string | null;
                                      }
                                    >(
                                      `/businesses/${catalog.id}/appointments`,
                                      "POST",
                                      {
                                        locationId,
                                        serviceId,
                                        staffMemberId: pendingSlot.staffId,
                                        ...(serviceQuantities
                                          ? { serviceQuantities }
                                          : {}),
                                        ...(extraIds.length
                                          ? { additionalServiceIds: extraIds }
                                          : {}),
                                        ...(products.length
                                          ? {
                                              requestedProducts: products.map(
                                                ({
                                                  productId,
                                                  quantity,
                                                  price,
                                                  expectedVariant,
                                                }) => ({
                                                  productId,
                                                  quantity,
                                                  price,
                                                  ...(expectedVariant !==
                                                  undefined
                                                    ? { expectedVariant }
                                                    : {}),
                                                }),
                                              ),
                                            }
                                          : {}),
                                        ...(user.role === "CUSTOMER"
                                          ? {
                                              checkoutRequestId: checkoutUUID(),
                                            }
                                          : {}),
                                        bookForSelf: true,
                                        ...(consultationRequested
                                          ? {
                                              customerNote:
                                                EXPERT_CONSULTATION_NOTE,
                                            }
                                          : {}),
                                        startsAt: pendingSlot.startsAt,
                                        confirmedQuote: {
                                          ...pendingSlot.quote,
                                          endsAt: pendingSlot.endsAt,
                                        },
                                      },
                                    );
                                  } catch (error) {
                                    recheckCheckout((n) => n + 1);
                                    if (
                                      !(error instanceof ApiError) ||
                                      error.status !== 409
                                    )
                                      throw error;
                                    if (products.length) {
                                      const updated = await productOrders
                                        .refreshSelection(
                                          api,
                                          catalog.id,
                                          products,
                                        )
                                        .catch(() => null);
                                      if (
                                        updated &&
                                        products.some((line) =>
                                          productOrders.productChange(
                                            line,
                                            updated,
                                          ),
                                        )
                                      ) {
                                        setProductReview(updated);
                                        setAvailabilityNotice("");
                                        return;
                                      }
                                    }
                                    if (user.role === "CUSTOMER") {
                                      const unread = await productOrders
                                        .readCheckoutReceipts(api)
                                        .catch(() => null);
                                      if (
                                        !unread ||
                                        unread.more ||
                                        unread.items.some(
                                          (item) =>
                                            item.kind === "booking" &&
                                            item.businessId === catalog.id,
                                        )
                                      ) {
                                        setAvailabilityNotice(
                                          "Seçimlerin korundu. Yeni randevu oluşturmadan önce son işlem kayıtlarını kontrol et.",
                                        );
                                        return;
                                      }
                                    }
                                    setPendingSlot(null);
                                    setSlots([]);
                                    setAvailabilityNotice(
                                      products.length
                                        ? "Saat, fiyat veya stok değişmiş olabilir. Ürünleri yenileyip sepeti ve saati tekrar onayla."
                                        : "Saat, fiyat veya süre değişti. Güncel seçenekleri yeniden açıp onayla.",
                                    );
                                    return;
                                  }
                                  setAvailabilityNotice("");
                                  setSlots([]);
                                  setPendingSlot(null);
                                  recheckCheckout((n) => n + 1);
                                  setConsultationChoice(null);
                                  const { customerNote, ...booking } = created;
                                  const verifiedConsultation =
                                    created.businessId === catalog.id
                                      ? expertConsultationFields(customerNote)
                                      : {};
                                  setSelected({
                                    ...booking,
                                    ...verifiedConsultation,
                                  });
                                  setResult(null);
                                  setResultRead("idle");
                                  setSummary("");
                                  setScreen("bookings");
                                  setNotice(
                                    consultationRequested &&
                                      !verifiedConsultation.requestsExpertConsultation
                                      ? "Randevun kaydedildi; uzman değerlendirme isteği doğrulanamadı. Tekrar randevu oluşturmadan kaydı kontrol et."
                                      : "Randevun kaydedildi. İşletmenin yanıtını Randevular ekranından takip edebilirsin.",
                                  );
                                })}
                              </View>
                            )}
                        </>
                      }
                    />
                    {user.role === "CUSTOMER" && (
                      <View style={styles.card}>
                        <AssistantPanel
                          authScopeKey={user.id}
                          api={api}
                          businessId={catalog.id}
                          kind="CUSTOMER_BEAUTY"
                          busy={busy}
                          run={run}
                          renderResult={(kind, value, request) => {
                            if (kind === "discovery.search") {
                              const matches = assistantServiceMatches(
                                value,
                                request,
                              );
                              if (!matches)
                                return (
                                  <Text>Hizmet sonuçları doğrulanamadı.</Text>
                                );
                              const city =
                                typeof request === "string"
                                  ? undefined
                                  : request.city.trim();
                              return matches.items.map((match) => (
                                <View
                                  key={match.businessId}
                                  style={styles.card}
                                >
                                  <PublishedCover
                                    uri={match.cover}
                                    name={match.name}
                                    ratio={2.5}
                                  />
                                  <Text style={styles.heading}>
                                    {match.name}
                                  </Text>
                                  <Text style={styles.body}>
                                    {[
                                      match.city,
                                      match.verified
                                        ? "Doğrulanmış işletme"
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </Text>
                                  {match.googleRating && (
                                    <Text style={styles.small}>
                                      {googlePlaces.googleRatingLabel(
                                        match.googleRating,
                                      )}
                                    </Text>
                                  )}
                                  {match.services.map((service) => (
                                    <View key={service.id}>
                                      {button(
                                        `${service.name} · ${formatPrice(service.price, service.currency)} · ${service.durationMinutes} dk`,
                                        async () => {
                                          await openPublishedService(
                                            {
                                              businessId: match.businessId,
                                              serviceId: service.id,
                                            },
                                            () =>
                                              serviceMatch.readMatchPublication(
                                                api,
                                                match,
                                                service.id,
                                                { city },
                                              ),
                                            undefined,
                                            city,
                                          );
                                        },
                                        true,
                                      )}
                                    </View>
                                  ))}
                                </View>
                              ));
                            }
                            if (
                              kind !== "beauty_dna.context" &&
                              kind !== "prediction.next_service" &&
                              kind !== "prediction.maintenance_window" &&
                              kind !== "customer.service_history"
                            )
                              return null;
                            return (
                              <CustomerAssistantResult
                                kind={kind}
                                result={value}
                                now={Date.now()}
                                busy={busy}
                                onChooseService={(suggestion) =>
                                  void run(async () => {
                                    await openPublishedService(
                                      {
                                        businessId: catalog.id,
                                        serviceId: suggestion.serviceId,
                                      },
                                      () =>
                                        customerAssistant.readBookableSuggestion(
                                          api,
                                          catalog.id,
                                          suggestion,
                                        ),
                                      suggestion.expiresAt,
                                    );
                                  })
                                }
                                serviceNames={Object.fromEntries(
                                  catalog.services.map((s) => [s.id, s.name]),
                                )}
                              />
                            );
                          }}
                        />
                      </View>
                    )}
                    {user?.role === "CUSTOMER" && (
                      <WhatsappInboxConsent
                        key={JSON.stringify([user.id, catalog.id])}
                        api={api}
                        businessId={catalog.id}
                        busy={busy}
                        run={run}
                      />
                    )}
                  </>
                )}
              </>
            )}
            {mode === "customer" && screen === "consultation" && (
              <>
                {button(
                  "Keşfete dön",
                  async () => {
                    setScreen("discover");
                  },
                  true,
                )}
                <AreaPicker
                  value={choice}
                  change={(area) => {
                    setChoice((current) => toggleArea(current, area));
                    if (reportFocused === area) setReportFocused(null);
                    setPlanFirst(false);
                  }}
                  busy={busy}
                />
                <VisualPermissionCenter
                  key={user.id + ":consultation-permissions"}
                  api={api}
                  busy={busy}
                  run={run}
                  onInvalidate={invalidatePrivateVisualViews}
                />
                <ConsultationLayout
                  reportFirst={!planFirst}
                  tools={
                    <>
                      <CarePlanner
                        browse={browsePlan}
                        ref={planEditor}
                        key={user.id}
                        api={api}
                        choice={choice}
                        plans={plans}
                        update={setPlans}
                        busy={busy}
                      />
                      <PublishedGoals
                        key={user.id}
                        api={api}
                        busy={busy}
                        browse={browsePlan}
                      />
                    </>
                  }
                  visual={
                    <VisualReadiness
                      key={user.id + ":" + visualPrivacyRevision}
                      api={api}
                      busy={busy}
                      run={run}
                    >
                      {(readiness) =>
                        [...areas]
                          .filter((area) => included(choice, area))
                          .sort(
                            (a, b) =>
                              Number(b === reportFocused) -
                              Number(a === reportFocused),
                          )
                          .map((area) => {
                            const details = {
                              hair: {
                                api: "HAIR",
                                label: "Saç",
                                title: "Saçına özel bakım",
                              },
                              skin: {
                                api: "SKIN",
                                label: "Cilt",
                                title: "Cildine özel bakım",
                              },
                              nail: {
                                api: "NAIL",
                                label: "Tırnak",
                                title: "Tırnaklarına özel bakım",
                              },
                            } as const;
                            const detail = details[area];
                            const values = visualInputs[area] ?? {
                              intent: "",
                              target: "",
                            };
                            const updateInput = (
                              key: "intent" | "target",
                              value: string,
                            ) =>
                              setVisualInputs((prev) => ({
                                ...prev,
                                [area]: {
                                  ...(prev[area] ?? { intent: "", target: "" }),
                                  [key]: value,
                                },
                              }));
                            return (
                              <View
                                key={area}
                                style={[styles.card, { marginBottom: 10 }]}
                              >
                                <VisualJourney
                                  key={user.id + ":" + area}
                                  area={detail.api}
                                  readiness={readiness}
                                  fields={
                                    <>
                                      {input(
                                        detail.label + " isteğin",
                                        values.intent,
                                        (value) => updateInput("intent", value),
                                      )}
                                      {input(
                                        detail.label + " hedefin",
                                        values.target,
                                        (value) => updateInput("target", value),
                                      )}
                                    </>
                                  }
                                  api={api}
                                  intent={values.intent}
                                  target={values.target}
                                  busy={busy}
                                  run={run}
                                  report={report}
                                  focusReport={() => {
                                    setReportFocused(area);
                                    setPlanFirst(false);
                                    workspaceScroll.current?.scrollTo({
                                      y: 0,
                                      animated: false,
                                    });
                                  }}
                                  onReportClosed={() => {
                                    setReportFocused((current) =>
                                      current === area ? null : current,
                                    );
                                    planEditor.current?.revoke(area);
                                  }}
                                  onPlan={(source) => {
                                    if (
                                      !planEditor.current?.suggest(source, area)
                                    ) {
                                      setNotice(
                                        "Önce açık düzenlemeyi bitir veya takvimi yeniden yükle.",
                                      );
                                      return;
                                    }
                                    setReportFocused(null);
                                    setPlanFirst(true);
                                    workspaceScroll.current?.scrollTo({
                                      y: 0,
                                      animated: false,
                                    });
                                  }}
                                  browse={browsePlan}
                                  onCategories={() => {
                                    openDock("discover");
                                    setDiscoveryQuery("");
                                    setDiscoveryCategory(null);
                                    setDiscoveryMode("service");
                                    clearDiscoveryResults();
                                  }}
                                  onPassport={(section) => {
                                    openDock("passport");
                                    setPassportStart(section);
                                    setPassportArea(detail.api);
                                  }}
                                  onExplore={(query) => {
                                    openDock("discover");
                                    setDiscoveryMode("service");
                                    setDiscoveryCategory(null);
                                    clearDiscoveryResults();
                                    setDiscoveryQuery(query);
                                  }}
                                  choose={(catalog, serviceId, staffId) =>
                                    choose(
                                      catalog,
                                      serviceId,
                                      staffId,
                                      catalog,
                                      !!staffId,
                                    )
                                  }
                                  restoreContext={(
                                    restoredIntent,
                                    restoredTarget,
                                  ) => {
                                    setVisualInputs((prev) => ({
                                      ...prev,
                                      [area]: {
                                        intent: restoredIntent,
                                        target: restoredTarget,
                                      },
                                    }));
                                  }}
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      gap: 9,
                                      alignItems: "center",
                                    }}
                                  >
                                    <StudioIcon name="spark" size={20} />
                                    <Text
                                      accessibilityRole="header"
                                      style={styles.heading}
                                    >
                                      {detail.title}
                                    </Text>
                                  </View>
                                </VisualJourney>
                              </View>
                            );
                          })
                      }
                    </VisualReadiness>
                  }
                />
              </>
            )}
            {mode === "customer" && screen === "passport" && (
              <>
                <PassportIntro
                  items={passport}
                  more={!!passportCursor}
                  ready={passportReady}
                />
                <PassportTimeline
                  initialSection={passportStart}
                  initialArea={passportArea}
                  navigationBusy={busy}
                  onConsultation={(selectedArea) => {
                    const target = passportConsultationArea(selectedArea);
                    if (busy || !target || mode !== "customer") return;
                    setChoice(target);
                    setReportFocused(target);
                    setPlanFirst(false);
                    openDock("consultation");
                  }}
                  key={user.id}
                  api={api}
                  items={passport}
                  ready={passportReady}
                  more={!!passportCursor}
                  rebook={user.role === "CUSTOMER" ? rebook : undefined}
                  program={
                    <CarePlanner
                      browse={browsePlan}
                      key={user.id}
                      api={api}
                      passport
                      choice="all"
                      plans={plans}
                      update={setPlans}
                      busy={busy}
                    />
                  }
                  emptyHistory={
                    <View style={styles.empty}>
                      <StudioIcon name="passport" size={34} />
                      <Text style={styles.heading}>
                        Hikâyen burada birikecek
                      </Text>
                      <Text style={styles.body}>
                        İşletmenin kaydettiği sonuç ve senin memnuniyet
                        bildirimin tamamlandığında bakım geçmişin güncellenir.
                      </Text>
                      {button(
                        "Randevularıma git",
                        async () => navigate("bookings"),
                        true,
                      )}
                    </View>
                  }
                  moreRecords={
                    passportCursor
                      ? button(
                          "Daha eski bakım kayıtları",
                          loadMorePassport,
                          true,
                        )
                      : null
                  }
                />
                <ExpertReviewPanel
                  key={user.id + ":expert-passport"}
                  api={api}
                  mode="passport"
                  busy={busy}
                  run={run}
                />
                {button(
                  "Fotoğraflı danışmanlığa git",
                  async () => {
                    setScreen("consultation");
                    workspaceScroll.current?.scrollTo({ y: 0 });
                  },
                  true,
                )}
                {user.role === "CUSTOMER" && (
                  <View style={styles.card}>
                    <PassportAssistant
                      key={user.id}
                      api={api}
                      actorId={user.id}
                      entries={passport}
                      busy={busy}
                      run={run}
                      onBook={async (businessId, suggestion) => {
                        if (!suggestion.serviceId) return;
                        await openPublishedService(
                          { businessId, serviceId: suggestion.serviceId },
                          () =>
                            customerAssistant.readBookableSuggestion(
                              api,
                              businessId,
                              suggestion,
                            ),
                          suggestion.expiresAt,
                        );
                      }}
                    />
                  </View>
                )}
              </>
            )}
            {mode === "business" && screen === "workspace" && (
              <>
                {business?.timezone ? (
                  <BusinessHome
                    key={JSON.stringify([
                      user.id,
                      business.id,
                      business.canReadFinance,
                      business.canManageSchedule,
                      business.canManageAppointments,
                    ])}
                    api={api}
                    b={business}
                    role={user.role}
                    busy={busy}
                    open={openWorkspaceDestination}
                    openVisit={(appointment, day) => {
                      if (
                        !business.canManageAppointments ||
                        appointment.businessId !== business.id
                      )
                        return;
                      setAgendaDate({ businessId: business.id, day });
                      navigate("bookings");
                      void run(() =>
                        loadResult({
                          ...appointment,
                          service: { name: appointment.serviceName },
                          staffId: appointment.expertId,
                        }),
                      );
                    }}
                  />
                ) : (
                  <Text style={styles.title}>İşletmem</Text>
                )}
                {!singleBusiness && (
                  <View style={styles.card}>
                    <Text style={styles.heading}>İşletmeni seç</Text>
                    {businesses.map((item) =>
                      button(
                        businessLabel(item, businesses, business?.id),
                        async () => {
                          setBusiness(item);
                          setName(item.name);
                          setBookings([]);
                          setSelected(null);
                          setResult(null);
                          setResultRead("idle");
                          setSummary("");
                          setRevenue(null);
                        },
                        item.id !== business?.id,
                      ),
                    )}
                    {!loading &&
                      readFailure !== screen &&
                      !businesses.length && (
                        <Text style={styles.body}>
                          Henüz bir işletmen yok. İlk işletmeni ekleyerek
                          başlayabilirsin.
                        </Text>
                      )}
                    {button(
                      "İşletmelerimi yenile",
                      async () => {
                        setRefresh((value) => value + 1);
                      },
                      true,
                    )}
                  </View>
                )}
                {business && (
                  <>
                    <View style={styles.card}>
                      {!business.timezone && (
                        <>
                          <Text style={styles.heading}>{business.name}</Text>
                          <Text style={styles.small}>
                            {business.isVerified
                              ? "Doğrulanmış işletme"
                              : "Doğrulama bekleniyor"}
                          </Text>
                        </>
                      )}
                      {business.timezone && (
                        <TeamSchedule
                          key={JSON.stringify([
                            user.id,
                            business.id,
                            business.canManageSchedule,
                          ])}
                          api={api}
                          businessId={business.id}
                          timezone={business.timezone}
                          canManage={business.canManageSchedule === true}
                          busy={busy}
                          run={run}
                        />
                      )}
                      <WorkspaceNavigation
                        canManageSchedule={business.canManageSchedule === true}
                        canReadFinance={business.canReadFinance === true}
                        view={businessView}
                        onView={setBusinessView}
                        onOpen={openWorkspaceDestination}
                        busy={busy}
                      />
                      {singleBusiness &&
                        button(
                          "İşletmelerimi yenile",
                          async () => {
                            setRefresh((v) => v + 1);
                          },
                          true,
                        )}
                    </View>
                    {showAppointmentMessaging && (
                      <View style={styles.card}>
                        <ConversationSafety
                          key={JSON.stringify([user.id, business.id])}
                          api={api}
                          actorId={user.id}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    )}
                    <NavigationPane visible={businessView === "professional"}>
                      <View style={styles.card}>
                        <BusinessConnections
                          key={JSON.stringify([user.id, business.id])}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                          onOpen={(destination) =>
                            openWorkspaceDestination(
                              connectionDestination(destination),
                            )
                          }
                        />
                      </View>
                    </NavigationPane>
                  </>
                )}
                {button(
                  "Yeni işletme ekle",
                  async () => {
                    setCreatingBusiness(!creatingBusiness);
                    setName("");
                  },
                  true,
                )}
                {creatingBusiness && (
                  <View style={styles.card}>
                    {input("İşletme / profil adı", name, setName)}
                    {button("İşletme oluştur", async () => {
                      const value = await api.request<Business>(
                        "/businesses",
                        "POST",
                        { name },
                      );
                      setBusiness(value);
                      setRefresh((v) => v + 1);
                      setBusinesses((values) => [...values, value]);
                      setName(value.name);
                      setCreatingBusiness(false);
                      setNotice(
                        "İşletmen kaydedildi. Hizmetlerini ve çalışma saatlerini ekleyebilirsin.",
                      );
                    })}
                  </View>
                )}
              </>
            )}
            {mode === "business" && screen === "b2b" && business && (
              <>
                {button(
                  "İşletmeme dön",
                  async () => setScreen("workspace"),
                  true,
                )}
                <Text style={styles.title}>{business.name}</Text>
                <BusinessB2B
                  restockNeed={
                    restock?.businessId === business.id ? restock : undefined
                  }
                  onOpenInventory={() => {
                    setRestock(undefined);
                    navigate("inventory");
                  }}
                  onShowDetails={() =>
                    workspaceScroll.current?.scrollTo({ y: 0 })
                  }
                  key={business.id}
                  api={api}
                  businessId={business.id}
                  busy={busy}
                  run={run}
                />
              </>
            )}
            {mode === "business" && screen === "customers" && business && (
              <>
                {button(
                  crmEntry?.businessId === business.id
                    ? "Takvime dön"
                    : "İşletmeme dön",
                  async () => {
                    const returning = crmEntry?.businessId === business.id;
                    setCrmEntry(null);
                    setScreen(returning ? "bookings" : "workspace");
                  },
                  true,
                )}
                <Text style={styles.title}>{business.name}</Text>
                <View style={styles.card}>
                  <BusinessCustomers
                    key={JSON.stringify([user.id, business.id])}
                    api={api}
                    businessId={business.id}
                    canReadInventory={business.canReadInventory === true}
                    renderRetailCollection={
                      business.canWriteFinance === true
                        ? (customerId, ticketId) => (
                            <AppointmentCollection
                              api={api}
                              authScopeKey={user.id}
                              businessId={business.id}
                              appointmentId={ticketId}
                              retail
                              retailCustomerId={customerId}
                              pendingStore={pendingCollections.current}
                              ticketStore={pendingTickets.current}
                              returnStore={pendingReturns.current}
                              busy={busy}
                              run={run}
                            />
                          )
                        : undefined
                    }
                    renderRetailSale={
                      business.canWriteFinance === true
                        ? (customerId) => (
                            <SalesTicket
                              api={api}
                              authScopeKey={user.id}
                              businessId={business.id}
                              appointmentId={null}
                              fixedCustomerId={customerId}
                              pendingStore={pendingTickets.current}
                              busy={busy}
                              run={run}
                              renderCollection={(ticketId) => (
                                <AppointmentCollection
                                  api={api}
                                  authScopeKey={user.id}
                                  businessId={business.id}
                                  appointmentId={ticketId}
                                  retail
                                  retailCustomerId={customerId}
                                  pendingStore={pendingCollections.current}
                                  ticketStore={pendingTickets.current}
                                  returnStore={pendingReturns.current}
                                  busy={busy}
                                  run={run}
                                />
                              )}
                            />
                          )
                        : undefined
                    }
                    onStartVisit={
                      business.canManageAppointments === true
                        ? (customerId) => {
                            setCrmEntry(null);
                            setSelected(null);
                            setResult(null);
                            setResultRead("idle");
                            setBookingEntry({
                              businessId: business.id,
                              customerId,
                              revision: Date.now(),
                            });
                            setScreen("bookings");
                          }
                        : undefined
                    }
                    authScopeKey={user.id}
                    initialCustomerId={
                      crmEntry?.businessId === business.id
                        ? crmEntry.customerId
                        : undefined
                    }
                    pendingNotes={pendingNotes.current}
                    pendingCustomers={pendingCustomers.current}
                    button={button}
                    input={input}
                  />
                </View>
              </>
            )}
            {mode === "business" && screen === "inventory" && business && (
              <>
                <View style={styles.row}>
                  <View style={styles.grow}>
                    {button(
                      "İşletmeme dön",
                      async () => setScreen("workspace"),
                      true,
                    )}
                  </View>
                  <View style={styles.grow}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Tedarikçiler ve teklifler"
                      disabled={busy}
                      style={[
                        styles.button,
                        styles.secondaryButton,
                        busy && styles.disabled,
                      ]}
                      onPress={() => void run(async () => setScreen("b2b"))}
                    >
                      <Text style={[styles.buttonText, styles.secondaryText]}>
                        Tedarik ve teklif
                      </Text>
                    </Pressable>
                  </View>
                </View>
                <Text style={styles.title}>{business.name}</Text>
                <InventoryWorkspace
                  key={JSON.stringify([user.id, business.id])}
                  busy={busy}
                  retail={
                    business.canWriteFinance ? (
                      <View style={styles.card}>
                        <SalesTicket
                          api={api}
                          authScopeKey={user.id}
                          businessId={business.id}
                          appointmentId={null}
                          pendingStore={pendingTickets.current}
                          busy={busy}
                          run={run}
                          renderCollection={(ticketId) => (
                            <AppointmentCollection
                              api={api}
                              authScopeKey={user.id}
                              businessId={business.id}
                              appointmentId={ticketId}
                              retail
                              pendingStore={pendingCollections.current}
                              ticketStore={pendingTickets.current}
                              returnStore={pendingReturns.current}
                              busy={busy}
                              run={run}
                            />
                          )}
                        />
                      </View>
                    ) : null
                  }
                >
                  <View style={styles.card}>
                    <ProductInventory
                      timezone={business.timezone}
                      onRestock={(query, unit) => {
                        setRestock({ businessId: business.id, query, unit });
                        setScreen("b2b");
                      }}
                      accessScope={business}
                      key={JSON.stringify([
                        user.id,
                        business.id,
                        business.canManageInventory,
                        business.canReadFinance,
                        business.canWriteFinance,
                      ])}
                      api={api}
                      businessId={business.id}
                      authScopeKey={user.id}
                      pendingStore={pendingStock.current}
                      pendingImportStore={pendingProductImports.current}
                      busy={busy}
                      run={run}
                    />
                  </View>
                </InventoryWorkspace>
              </>
            )}
            {mode === "business" &&
              screen === "setup" &&
              business?.canManageSchedule && (
                <>
                  {button(
                    "İşletmeme dön",
                    async () => {
                      setScreen("workspace");
                    },
                    true,
                  )}
                  <Text style={styles.title}>{business.name}</Text>
                  <View style={styles.card}>
                    <BusinessSetup
                      canManageSchedule={business.canManageSchedule === true}
                      canManageInventory={business.canManageInventory === true}
                      key={business.id}
                      api={api}
                      businessId={business.id}
                      busy={busy}
                      run={run}
                    />
                  </View>
                  <View style={styles.card}>
                    <Text style={styles.heading}>Profil</Text>
                    {input("İşletme / profil adı", name, setName)}
                    {button("Profil adını kaydet", async () => {
                      const value = await api.request<Business>(
                        `/businesses/${business.id}`,
                        "PATCH",
                        { name },
                      );
                      setBusiness({ ...business, ...value });
                      setBusinesses((values) =>
                        values.map((item) =>
                          item.id === value.id ? { ...item, ...value } : item,
                        ),
                      );
                      setNotice("Profil kaydedildi.");
                    })}
                    {button(
                      "Profili katalogda yayınla",
                      async () => {
                        setBusiness({
                          ...business,
                          ...(await api.request<Business>(
                            `/businesses/${business.id}`,
                            "PATCH",
                            { isPublic: true },
                          )),
                        });
                        setNotice(
                          "Profilin katalogda görünür oldu. İşletme doğrulaması ayrı olarak değerlendirilir.",
                        );
                      },
                      true,
                    )}
                  </View>
                  <View style={styles.card}>
                    {business.canManageTicketOperators && (
                      <View style={styles.card}>
                        <TicketOperatorSettings
                          key={user.id + ":" + business.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    )}
                  </View>
                  <View style={styles.card}>
                    <BusinessIntelligenceSetup
                      key={business.id}
                      api={api}
                      businessId={business.id}
                      busy={busy}
                      run={run}
                    />
                  </View>
                </>
              )}
            {mode === "business" && screen === "insights" && (
              <>
                <View style={styles.hero}>
                  <Text style={styles.title}>Kasa ve işletme özeti</Text>
                  <Text style={styles.body}>
                    {business?.name ??
                      "Önce İşletmem ekranından bir işletme seç."}
                  </Text>
                </View>
                {business && !business.canReadFinance && (
                  <Text>Bu işletmede finans görüntüleme yetkiniz yok.</Text>
                )}
                {business?.canReadFinance && (
                  <View
                    key={JSON.stringify([
                      user.id,
                      business.id,
                      business.canWriteFinance,
                    ])}
                    style={styles.card}
                  >
                    <InsightNavigation
                      section={insightSection}
                      onSelect={setInsightSection}
                      busy={busy}
                    />
                    <NavigationPane visible={insightSection === "cash"}>
                      <View style={styles.card}>
                        <DailyClose
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                      <View style={styles.card}>
                        <Text style={styles.heading}>
                          Son 30 günlük gelir özeti
                        </Text>
                        {revenue ? (
                          <>
                            <Text style={styles.small}>
                              {revenue.start} –{" "}
                              {new Date(
                                Date.parse(revenue.endExclusive) - 86400000,
                              )
                                .toISOString()
                                .slice(0, 10)}{" "}
                              · {revenue.timezone}
                            </Text>
                            {!revenue.fullHistoryPossible && (
                              <Text style={styles.small}>
                                İşletme geçmişi 30 günü kapsamıyor.
                              </Text>
                            )}
                            {!revenue.totals.length && (
                              <Text style={styles.body}>
                                Henüz kayıtlı tahsilat yok.
                              </Text>
                            )}
                            {revenue.totals.map((row) => (
                              <View key={row.currency} style={{ gap: 5 }}>
                                <Text style={styles.small}>
                                  Kayıtlı brüt gelir · {row.currency}
                                </Text>
                                <Text style={styles.amount}>
                                  {formatMinorUnits(
                                    row.grossRevenueMinor,
                                    row.currency,
                                  )}
                                </Text>
                                <Text style={styles.small}>
                                  Net gelir ·{" "}
                                  {formatMinorUnits(
                                    row.netRevenueMinor,
                                    row.currency,
                                  )}
                                </Text>
                                <Text style={styles.small}>
                                  İade ·{" "}
                                  {formatMinorUnits(
                                    row.refundsMinor,
                                    row.currency,
                                  )}
                                </Text>
                              </View>
                            ))}
                          </>
                        ) : (
                          !loading && (
                            <Text style={styles.body}>
                              Gelir özeti yüklenemedi. Yeniden deneyebilirsin.
                            </Text>
                          )
                        )}
                        {button(
                          "Gelir özetini yenile",
                          async () => {
                            setRefresh((value) => value + 1);
                          },
                          true,
                        )}
                      </View>
                      {business.canWriteFinance && (
                        <View style={styles.card}>
                          <CashDesk
                            authScopeKey={user.id}
                            api={api}
                            businessId={business.id}
                            busy={busy}
                            run={run}
                          />
                        </View>
                      )}
                    </NavigationPane>
                    <NavigationPane visible={insightSection === "accounting"}>
                      <View style={styles.card}>
                        <FinancialReconciliation
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                      <View style={styles.card}>
                        <FinanceIntegrity
                          key={user.id + ":" + business.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                      {business.canWriteFinance && (
                        <View style={styles.card}>
                          <RecoveryReview
                            authScopeKey={user.id}
                            api={api}
                            businessId={business.id}
                            busy={busy}
                            run={run}
                          />
                        </View>
                      )}
                    </NavigationPane>
                    <NavigationPane visible={insightSection === "earnings"}>
                      <View style={styles.card}>
                        <StaffFinance
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    </NavigationPane>
                    <NavigationPane visible={insightSection === "accounting"}>
                      <View style={styles.card}>
                        <AICostOverview
                          key={user.id + ":" + business.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                      <View style={styles.card}>
                        <AccountingExport
                          key={business.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                      <View style={styles.card}>
                        <OperatingExpenses
                          writable={business.canWriteFinance === true}
                          key={user.id + ":" + business.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    </NavigationPane>
                    <NavigationPane visible={insightSection === "contribution"}>
                      <View style={styles.card}>
                        <ServiceContribution
                          key={JSON.stringify([user.id, business.id])}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    </NavigationPane>
                    <NavigationPane visible={insightSection === "acquisition"}>
                      <View style={styles.card}>
                        <BusinessGrowthSummary
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    </NavigationPane>
                    <NavigationPane visible={insightSection === "growth"}>
                      <View style={styles.card}>
                        <FinancialForecast
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                      <View style={styles.card}>
                        <AssistantPanel
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          kind="BUSINESS_GROWTH"
                          busy={busy}
                          run={run}
                          renderResult={(kind, value) => {
                            if (
                              kind !== "inventory.low_stock" &&
                              kind !== "financial.forecast_summary" &&
                              kind !== "financial.daily_close_status" &&
                              kind !== "growth.completed_booking_summary" &&
                              kind !== "business_intelligence.insights" &&
                              kind !== "business_intelligence.opportunities" &&
                              kind !==
                                "business_intelligence.recommendations" &&
                              kind !== "marketplace.demand" &&
                              kind !== "marketplace.capacity"
                            )
                              return null;
                            return (
                              <BusinessAssistantResult
                                kind={kind}
                                result={value}
                                busy={busy}
                                onOpen={(destination) => {
                                  if (
                                    destination === "finance" ||
                                    destination === "daily-close" ||
                                    destination === "acquisition" ||
                                    destination === "contribution"
                                  ) {
                                    setInsightSection(
                                      destination === "contribution"
                                        ? "contribution"
                                        : destination === "daily-close"
                                          ? "cash"
                                          : destination === "acquisition"
                                            ? "acquisition"
                                            : "growth",
                                    );
                                    workspaceScroll.current?.scrollTo({ y: 0 });
                                    return;
                                  }
                                  navigate(
                                    destination === "appointments"
                                      ? "bookings"
                                      : destination === "recovery"
                                        ? "customers"
                                        : destination,
                                  );
                                }}
                              />
                            );
                          }}
                        />
                      </View>
                      <View style={styles.card}>
                        <AssistantPanel
                          authScopeKey={user.id}
                          api={api}
                          businessId={business.id}
                          kind="PROFESSIONAL_COPILOT"
                          busy={busy}
                          run={run}
                          renderResult={(kind, value) => {
                            if (
                              kind !== "professional_intelligence.context" &&
                              kind !== "professional_intelligence.timeline"
                            )
                              return null;
                            return (
                              <ProfessionalAssistantResult
                                kind={kind}
                                result={value}
                                skillNames={{}}
                                eventNames={{}}
                              />
                            );
                          }}
                        />
                      </View>
                      <View style={styles.card}>
                        <BusinessDemand
                          key={business.id}
                          api={api}
                          businessId={business.id}
                          busy={busy}
                          run={run}
                        />
                      </View>
                    </NavigationPane>
                  </View>
                )}
              </>
            )}
            {screen === "bookings" && (
              <>
                <View style={styles.hero}>
                  <Text style={styles.eyebrow}>
                    {mode === "customer"
                      ? "SANA AYRILAN ZAMAN"
                      : (business?.name ?? "ORZELL İŞLETME")}
                  </Text>
                  <Text style={styles.title}>
                    {mode === "customer" ? "Randevularım" : "Randevular"}
                  </Text>
                  <Text style={styles.body}>
                    {mode === "customer"
                      ? "Yaklaşan deneyimlerin ve randevu durumların."
                      : "Randevuları takip et, işlem ve sonuçlarını yönet."}
                  </Text>
                </View>
                {mode === "customer" && user.role === "CUSTOMER" && (
                  <ProductOrders
                    key={user.id}
                    api={api}
                    mode="history"
                    run={run}
                    busy={busy}
                  />
                )}
                {readFailure !== screen &&
                  !loading &&
                  (mode === "customer" || (business && !business.timezone)) &&
                  button("Randevuları yenile", () => loadBookings(), true)}
                {mode === "business" && !business && (
                  <Text style={styles.notice}>
                    İşletmem ekranından bir işletme seç.
                  </Text>
                )}
                {!loading &&
                  readFailure !== screen &&
                  (mode === "customer" || (!!business && !business.timezone)) &&
                  !bookings.length && (
                    <View style={styles.empty}>
                      <StudioIcon name="bookings" size={32} />
                      <Text style={styles.heading}>Henüz randevu yok</Text>
                      <Text style={styles.body}>
                        {mode === "customer"
                          ? "Sana uygun bir hizmet seçerek ilk randevunu oluşturabilirsin."
                          : "Seçilen işletmenin randevuları burada görünecek."}
                      </Text>
                      {mode === "customer" &&
                        button("Hizmetleri keşfet", async () => {
                          setScreen("discover");
                        })}
                    </View>
                  )}
                {mode === "business" &&
                  business?.timezone &&
                  !selected &&
                  !loading &&
                  readFailure !== screen && (
                    <ExpertDay
                      key={JSON.stringify([user.id, business.id])}
                      api={api}
                      businessId={business.id}
                      timezone={business.timezone}
                      canManageSchedule={business.canManageSchedule === true}
                      canManageAppointments={
                        business.canManageAppointments === true
                      }
                      authScopeKey={user.id}
                      pendingBookings={pendingManagerBookings.current}
                      bookingEntry={
                        bookingEntry?.businessId === business.id
                          ? bookingEntry
                          : undefined
                      }
                      onBookingEntryHandled={(revision) =>
                        setBookingEntry((current) =>
                          current?.revision === revision ? null : current,
                        )
                      }
                      day={
                        agendaDate?.businessId === business.id
                          ? agendaDate.day
                          : todayIso(0, business.timezone)
                      }
                      onDayChange={(day) =>
                        setAgendaDate({ businessId: business.id, day })
                      }
                      busy={busy}
                      run={run}
                      open={(item) => loadResult(item)}
                    />
                  )}
                {(!selected || mode === "customer") &&
                  bookings.map((item) => (
                    <Pressable
                      key={item.id}
                      accessibilityRole="button"
                      accessibilityLabel={[
                        item.bookingLabel ?? item.service.name,
                        visitContext(item, business).place,
                        visitTime(item, business),
                        statusLabels[item.status] ?? "Durum bilgisi alınamadı",
                        formatPrice(item.price, item.currency),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      accessibilityState={{
                        selected: selected?.id === item.id,
                        disabled: busy,
                      }}
                      disabled={busy}
                      style={[
                        styles.card,
                        selected?.id === item.id && styles.choiceSelected,
                      ]}
                      onPress={() => void run(() => loadResult(item))}
                    >
                      <Text style={styles.badge}>
                        {statusLabels[item.status] ?? "Durum bilgisi alınamadı"}
                      </Text>
                      <Text style={styles.heading}>
                        {item.bookingLabel ?? item.service.name}
                      </Text>
                      <Text style={styles.body}>
                        {visitContext(item, business).place
                          ? visitContext(item, business).place + "\n"
                          : ""}
                        {visitTime(item, business)}
                      </Text>
                      <Text style={styles.price}>
                        {formatPrice(item.price, item.currency)}
                      </Text>
                    </Pressable>
                  ))}
                {mode === "customer" &&
                  bookingCursor &&
                  button(
                    "Daha fazla randevu göster",
                    () => loadBookings(bookingCursor),
                    true,
                  )}
                {selected && (
                  <View style={styles.card}>
                    {mode === "business" &&
                      button(
                        "Takvime dön",
                        async () => {
                          setSelected(null);
                          setResult(null);
                          setResultRead("idle");
                          setSummary("");
                        },
                        true,
                      )}
                    <Text style={styles.step}>RANDEVU DETAYI</Text>
                    <Text style={styles.heading}>
                      {selected.bookingLabel ?? selected.service.name}
                    </Text>
                    {selected.requestsExpertConsultation && (
                      <Text style={styles.body}>
                        İşlem öncesi kişisel uzman değerlendirmesi talebi. Uzman
                        onayı veya sonuç garantisi değildir.
                      </Text>
                    )}
                    {selected.requestedProducts?.map((p) => (
                      <Text key={p.productId} style={styles.body}>
                        Ürün talebi · {p.name}
                        {p.variantLabel ? " · " + p.variantLabel : ""} ×{" "}
                        {p.quantity} · Teslimde ayrıca ödenir
                      </Text>
                    ))}
                    <Text style={styles.body}>
                      {visitContext(selected, business).place
                        ? visitContext(selected, business).place + "\n"
                        : ""}
                      {visitTime(selected, business)} ·{" "}
                      {statusLabels[selected.status]}
                    </Text>
                    {mode === "business" && business && (
                      <>
                        <Text style={styles.heading}>
                          {selected.customerName ||
                            businessBookingEmail(selected, business.id) ||
                            "Müşteri profili"}
                        </Text>
                        {selected.staffName && (
                          <Text style={styles.body}>
                            Uzman: {selected.staffName}
                          </Text>
                        )}
                        {selected.endsAt && (
                          <Text style={styles.body}>
                            Bitiş:{" "}
                            {visitTime(selected, business, selected.endsAt)}
                          </Text>
                        )}
                        <Text style={styles.price}>
                          {formatPrice(selected.price, selected.currency)}
                        </Text>
                        {business.canManageAppointments &&
                          selected.businessId === business.id &&
                          selected.businessCustomerId && (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel="Müşteri kartını aç"
                              disabled={busy}
                              style={[styles.button, styles.secondaryButton]}
                              onPress={() => {
                                const id = selected.businessCustomerId;
                                if (!id) return;
                                navigate("customers");
                                setCrmEntry({
                                  businessId: business.id,
                                  customerId: id,
                                });
                              }}
                            >
                              <Text style={styles.secondaryText}>
                                Müşteri kartını aç ›
                              </Text>
                            </Pressable>
                          )}
                      </>
                    )}
                    {showAppointmentMessaging &&
                      mode === "customer" &&
                      selected.own &&
                      selected.status === "PENDING" &&
                      selected.requestsExpertConsultation && (
                        <Text style={styles.body}>
                          Uzman görüşmesi randevu onaylandıktan sonra açılır.
                        </Text>
                      )}
                    {showAppointmentMessaging &&
                      mode === "customer" &&
                      selected.own &&
                      selected.status !== "PENDING" && (
                        <ConversationSafety
                          key={JSON.stringify([user.id, selected.id])}
                          api={api}
                          actorId={user.id}
                          businessId={selected.businessId}
                          appointmentId={selected.id}
                          canSend={appointmentMessaging.canSendForAppointment(
                            selected.status,
                          )}
                          expertConsultation={
                            selected.requestsExpertConsultation === true
                          }
                          busy={busy}
                          run={run}
                        />
                      )}
                    {((mode === "customer" && selected.own) ||
                      (mode === "business" &&
                        showAppointmentMessaging &&
                        business?.id === selected.businessId &&
                        appointmentMessaging.canSendForAppointment(
                          selected.status,
                        ))) && (
                      <ExpertReviewPanel
                        key={JSON.stringify([
                          user.id,
                          mode,
                          selected.businessId,
                          selected.id,
                        ])}
                        api={api}
                        mode={mode === "customer" ? "owner" : "expert"}
                        businessId={selected.businessId}
                        appointmentId={selected.id}
                        allowShare={
                          showAppointmentMessaging &&
                          appointmentMessaging.canSendForAppointment(
                            selected.status,
                          )
                        }
                        busy={busy}
                        run={run}
                      />
                    )}
                    {resultRead === "loading" && (
                      <Text style={styles.body}>Sonuç bilgisi yükleniyor.</Text>
                    )}
                    {resultRead === "error" && (
                      <>
                        <Text style={styles.body}>
                          Sonuç bilgisi yüklenemedi. Tekrar yükleyin.
                        </Text>
                        {button("Sonuç bilgisini yeniden yükle", () =>
                          loadResult(selected),
                        )}
                      </>
                    )}
                    {mode === "customer" &&
                      selected.own &&
                      ["PENDING", "CONFIRMED"].includes(selected.status) &&
                      Date.parse(selected.startsAt) > Date.now() &&
                      (cancelTarget === selected.id ? (
                        <>
                          <Text style={styles.body}>
                            Bu randevuyu iptal etmek istediğine emin misin?
                            {"\n"}
                            {visitContext(selected, business).place} ·{" "}
                            {visitTime(selected, business)}
                          </Text>
                          {button("İptali onayla", cancelSelectedAppointment)}
                          {button(
                            "Vazgeç",
                            async () => {
                              setCancelTarget(null);
                            },
                            true,
                          )}
                        </>
                      ) : (
                        button(
                          "Randevuyu iptal et",
                          async () => {
                            setCancelTarget(selected.id);
                          },
                          true,
                        )
                      ))}
                    {mode === "customer" &&
                      selected.own?.status === "COMPLETED" &&
                      reviewVisit(selected.own)}
                    {mode === "customer" &&
                      selected.own?.status === "COMPLETED" &&
                      rebook(
                        historicalBookingTarget(
                          selected.businessId,
                          selected.own,
                        ),
                      )}
                    {mode === "business" &&
                      business?.canManageAppointments &&
                      business.id === selected.businessId && (
                        <>
                          {business.id === selected.businessId &&
                            business.timezone &&
                            selected.staffId &&
                            selected.locationId &&
                            selected.endsAt &&
                            selected.updatedAt &&
                            (selected.status === "PENDING" ||
                              selected.status === "CONFIRMED") &&
                            Date.parse(selected.startsAt) > Date.now() && (
                              <AppointmentReschedule
                                key={`${selected.businessId}:${selected.id}:${selected.updatedAt}`}
                                api={api}
                                item={{
                                  id: selected.id,
                                  businessId: selected.businessId,
                                  status: selected.status,
                                  startsAt: selected.startsAt,
                                  endsAt: selected.endsAt,
                                  updatedAt: selected.updatedAt,
                                }}
                                timezone={business.timezone}
                                busy={busy}
                                run={run}
                                onChangeAttempt={async (action) => {
                                  setSelected(null);
                                  setResult(null);
                                  setCancelTarget(null);
                                  setBookings([]);
                                  try {
                                    await action();
                                  } finally {
                                    await loadBookings();
                                  }
                                  setNotice(
                                    "Randevunun yeni saati kaydedildi.",
                                  );
                                }}
                              />
                            )}
                          {business?.id === selected.businessId &&
                            selected.status === "CONFIRMED" &&
                            Date.parse(selected.startsAt) > Date.now() &&
                            Date.parse(selected.startsAt) <=
                              Date.now() + 86_400_000 && (
                              <WhatsappReminder
                                key={selected.id}
                                api={api}
                                businessId={selected.businessId}
                                appointmentId={selected.id}
                                busy={busy}
                                run={run}
                              />
                            )}
                          {visitTarget ? (
                            <View style={{ gap: 8 }}>
                              <Text style={styles.heading}>
                                {statusLabels[selected.status]} →{" "}
                                {statusLabels[visitTarget]}
                              </Text>
                              <Text style={styles.body}>
                                Durum değişikliği tahsilat veya iade oluşturmaz.
                              </Text>
                              <TextInput
                                accessibilityLabel="İşlem gerekçesi"
                                placeholder={
                                  ["CANCELLED", "NO_SHOW"].includes(visitTarget)
                                    ? "Gerekçe (zorunlu)"
                                    : "Gerekçe (isteğe bağlı)"
                                }
                                placeholderTextColor={palette.muted}
                                value={visitReason}
                                onChangeText={setVisitReason}
                                maxLength={500}
                                editable={!busy}
                                style={styles.input}
                              />
                              {button("Durumu onayla", () =>
                                changeStatus(visitTarget),
                              )}
                              {button(
                                "Vazgeç",
                                async () => {
                                  setVisitTarget(null);
                                  setVisitReason("");
                                },
                                true,
                              )}
                            </View>
                          ) : selected.updatedAt ? (
                            visitActions.map((status) =>
                              button(
                                actionLabels[status] ?? "Durumu güncelle",
                                async () => {
                                  setVisitTarget(status);
                                  setVisitReason("");
                                },
                                true,
                              ),
                            )
                          ) : visitActions.length > 0 ? (
                            <Text style={styles.body}>
                              Güncel işlem sürümü alınamadı. Takvimden tekrar
                              açın.
                            </Text>
                          ) : null}
                          {button(
                            "Durum geçmişi",
                            async () => {
                              setVisitHistory(null);
                              setVisitHistory(
                                await businessAppointments.readAppointmentHistory(
                                  api,
                                  business.id,
                                  selected.id,
                                ),
                              );
                            },
                            true,
                          )}
                          {visitHistory && (
                            <View style={{ gap: 6 }}>
                              {!visitHistory.length && (
                                <Text style={styles.body}>
                                  Geçmiş kaydı yok.
                                </Text>
                              )}
                              {visitHistory.map((entry) => (
                                <View
                                  key={entry.id}
                                  style={{
                                    borderBottomWidth: 1,
                                    borderColor: palette.border,
                                    paddingVertical: 8,
                                  }}
                                >
                                  <Text>
                                    {entry.fromStatus
                                      ? statusLabels[entry.fromStatus] + " → "
                                      : ""}
                                    {statusLabels[entry.toStatus]}
                                  </Text>
                                  <Text style={styles.small}>
                                    {visitTime(
                                      selected,
                                      business,
                                      entry.changedAt,
                                    )}
                                    {entry.reason ? " · " + entry.reason : ""}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          )}
                          {selected.status === "COMPLETED" &&
                            resultRead === "ready" &&
                            !result && (
                              <>
                                {input(
                                  "Yapılan işlemin sonucu",
                                  summary,
                                  setSummary,
                                )}
                                {button("Sonucu kaydet", async () => {
                                  if (resultRead !== "ready" || result) return;
                                  if (
                                    !summary.trim() ||
                                    summary.length > 2000
                                  ) {
                                    setNotice(
                                      "Sonucu 1–2000 karakter arasında yazın.",
                                    );
                                    return;
                                  }
                                  setResult(
                                    await api.request<MvpResult>(
                                      `${resultPath}/result`,
                                      "POST",
                                      {
                                        summary,
                                        idempotencyKey: key(
                                          `${resultPath}:${summary}`,
                                        ),
                                      },
                                    ),
                                  );
                                  setSummary("");
                                  setNotice("Sonuç kaydedildi.");
                                })}
                              </>
                            )}
                        </>
                      )}
                    {mode === "business" &&
                      business?.canWriteFinance &&
                      business.id === selected.businessId &&
                      selected.status === "COMPLETED" && (
                        <AppointmentCollection
                          api={api}
                          authScopeKey={user.id}
                          businessId={business.id}
                          appointmentId={selected.id}
                          requestedProducts={selected.requestedProducts}
                          pendingStore={pendingCollections.current}
                          ticketStore={pendingTickets.current}
                          returnStore={pendingReturns.current}
                          busy={busy}
                          run={run}
                        />
                      )}
                    {mode === "business" &&
                      business?.canManageAppointments &&
                      business.id === selected.businessId &&
                      selected.status === "COMPLETED" && (
                        <AppointmentMaterials
                          canCorrect={business.canManageInventory === true}
                          onRestock={(query, unit) => {
                            setRestock({
                              businessId: business.id,
                              query,
                              unit,
                            });
                            navigate("b2b");
                          }}
                          key={`${selected.businessId}:${selected.id}`}
                          api={api}
                          businessId={selected.businessId}
                          appointmentId={selected.id}
                          busy={busy}
                          run={run}
                        />
                      )}
                    {result && (
                      <>
                        <Text style={styles.step}>BAKIM SONUCUN</Text>
                        <Text style={styles.body}>{result.summary}</Text>
                        <Text style={styles.small}>
                          Memnuniyet:{" "}
                          {result.satisfaction
                            ? (outcomeLabels[result.satisfaction.outcome] ??
                              "Bildirildi")
                            : "Henüz bildirilmedi"}
                        </Text>
                        {mode === "customer" &&
                          !result.satisfaction &&
                          (
                            [
                              ["SATISFIED", "Memnunum"],
                              ["UNSATISFIED", "Memnun değilim"],
                              ["UNSURE", "Emin değilim"],
                            ] as const
                          ).map(([outcome, label]) =>
                            button(label, async () => {
                              await api.request(
                                `${resultPath}/satisfaction`,
                                "POST",
                                {
                                  outcome,
                                  idempotencyKey: key(
                                    `${resultPath}:${outcome}`,
                                  ),
                                },
                              );
                              setResult({
                                ...result,
                                satisfaction: { outcome },
                              });
                            }),
                          )}
                      </>
                    )}
                  </View>
                )}
              </>
            )}
            {screen === "account" && (
              <>
                <View style={styles.hero}>
                  <Text style={styles.eyebrow}>ORZELL HESABIN</Text>
                  <Text style={styles.title}>Hesabım</Text>
                  <Text style={styles.body}>{email.trim().toLowerCase()}</Text>
                </View>
                <View style={styles.card}>
                  <Text style={styles.heading}>Kullanım alanın</Text>
                  <Text style={styles.body}>
                    {mode === "customer"
                      ? "Kişisel bakım ve randevularını buradan takip edebilirsin."
                      : "İşletme yönetim alanındasın."}
                  </Text>
                  {button(
                    mode === "customer"
                      ? "İşletme alanına geç"
                      : "Kişisel hesabıma geç",
                    async () => {
                      const next =
                        mode === "customer" ? "business" : "customer";
                      reset();
                      setMode(next);
                      setScreen(next === "business" ? "workspace" : "discover");
                    },
                  )}
                </View>
                {mode === "customer" && user.role === "CUSTOMER" && (
                  <View style={styles.card}>
                    <CustomerNotifications
                      key={user.id}
                      api={api}
                      busy={busy}
                      run={run}
                    />
                  </View>
                )}
                {mode === "customer" && user.role === "CUSTOMER" && (
                  <View style={styles.card}>
                    <CustomerDemandRequests
                      key={user.id}
                      api={api}
                      busy={busy}
                      run={run}
                      onCheck={checkSavedDemand}
                    />
                    <DemandNotices
                      api={api}
                      authScopeKey={user.id}
                      onError={report}
                      onCheck={checkSavedDemand}
                    />
                  </View>
                )}
                {mode === "customer" && user.role === "CUSTOMER" && (
                  <View style={styles.card}>
                    <CustomerBusinesses
                      key={user.id}
                      api={api}
                      actorId={user.id}
                      busy={busy}
                      run={run}
                      onChoose={(id) => choose({ id })}
                    />
                  </View>
                )}
                {mode === "customer" && (
                  <VisualPermissionCenter
                    key={user.id + ":profile-permissions"}
                    api={api}
                    busy={busy}
                    run={run}
                    onInvalidate={invalidatePrivateVisualViews}
                  />
                )}
                {mode === "customer" && user.role === "CUSTOMER" && (
                  <View style={styles.card}>
                    <LaunchInterestPanel
                      key={user.id}
                      api={api}
                      actorId={user.id}
                      busy={busy}
                      run={run}
                    />
                  </View>
                )}
                <View style={styles.card}>
                  <AccountDeletion key={user.id} api={api} />
                </View>
                {policyNavigation}
                <View style={styles.card}>
                  <Text style={styles.body}>
                    Hesabın kişiseldir. Ortak kullanılan cihazlardan ayrılırken
                    çıkış yap.
                  </Text>
                  {button(
                    "Çıkış yap",
                    async () => {
                      endLocalSession();
                      await api.logout();
                    },
                    true,
                  )}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
      {user && (
        <StudioDock
          key={JSON.stringify([user.id, mode, business?.id, screen])}
          mode={mode}
          screen={screen}
          home={home}
          access={{
            manage: business?.canManageSchedule === true,
            finance: business?.canReadFinance === true,
            selected: !!business,
          }}
          busy={busy}
          open={openDock}
        />
      )}
    </KeyboardScreen>
  );
}

const useAppStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    header: {
      paddingHorizontal: 16,
      paddingVertical: 5,
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      borderBottomWidth: 1,
      borderBottomColor: palette.border,
    },
    accountLink: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "flex-end",
      gap: 8,
      flexShrink: 1,
    },
    modeLabel: { flexShrink: 1, fontSize: 12, color: palette.muted },
    content: {
      padding: 16,
      paddingTop: 14,
      paddingBottom: 36,
      maxWidth: 760,
      width: "100%",
      alignSelf: "center",
      gap: 15,
      flexGrow: 1,
    },
    hero: { gap: 12, paddingVertical: 8 },
    eyebrow: {
      color: palette.lavender,
      fontSize: 10,
      letterSpacing: 2,
      fontWeight: "600",
    },
    title: {
      color: palette.text,
      fontSize: 28,
      lineHeight: 36,
      fontWeight: "600",
      letterSpacing: -1,
    },
    heading: {
      color: palette.text,
      fontSize: 19,
      lineHeight: 26,
      fontWeight: "600",
    },
    body: { color: palette.muted, fontSize: 14, lineHeight: 23 },
    small: { color: palette.muted, fontSize: 12, lineHeight: 20 },
    fieldLabel: {
      color: palette.text,
      fontSize: 14,
      fontWeight: "500",
      lineHeight: 21,
    },
    policyNavigation: {
      flexDirection: "row",
      flexWrap: "wrap",
      justifyContent: "center",
      columnGap: 16,
    },
    policyLink: {
      minHeight: 44,
      justifyContent: "center",
    },
    policyLabel: {
      color: palette.lavender,
      fontSize: 12,
      textDecorationLine: "underline",
    },
    footerNote: {
      color: palette.muted,
      fontSize: 12,
      lineHeight: 20,
      textAlign: "center",
      paddingHorizontal: 12,
    },
    card: {
      padding: 15,
      backgroundColor: palette.surface,
      borderRadius: 18,
      gap: 12,
      borderWidth: 1,
      borderColor: palette.border,
    },
    confirmCard: {
      padding: 22,
      backgroundColor: palette.raised,
      borderRadius: 22,
      gap: 16,
      borderWidth: 1,
      borderColor: palette.lavender,
    },
    featureCard: {
      backgroundColor: palette.raised,
      borderRadius: 22,
      padding: 20,
      flexDirection: "row",
      alignItems: "center",
      gap: 16,
      borderWidth: 1,
      borderColor: palette.border,
    },
    featureMark: { color: palette.lavender, fontSize: 34 },
    arrow: { color: palette.lavender, fontSize: 28 },
    grow: { flex: 1, gap: 5, minWidth: 0 },
    row: {
      flexDirection: "row",
      alignItems: "center",
      flexWrap: "wrap",
      gap: 10,
    },
    avatar: {
      width: 48,
      height: 48,
      borderRadius: 16,
      backgroundColor: palette.raised,
      alignItems: "center",
      justifyContent: "center",
    },
    avatarText: { color: palette.lavender, fontSize: 17, fontWeight: "600" },
    input: {
      color: palette.text,
      backgroundColor: palette.field,
      borderColor: palette.border,
      borderWidth: 1,
      borderRadius: 14,
      padding: 15,
      minHeight: 52,
      fontSize: 15,
    },
    button: {
      backgroundColor: palette.primary,
      borderWidth: 1,
      borderColor: palette.lavender,
      borderRadius: 13,
      padding: 13,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
    },
    buttonText: {
      color: "#ffffff",
      fontSize: 14,
      fontWeight: "600",
      textAlign: "center",
      lineHeight: 20,
    },
    secondaryButton: {
      backgroundColor: "transparent",
      borderColor: palette.border,
      borderWidth: 1,
    },
    secondaryText: { color: palette.lavender },
    disabled: { opacity: 0.5 },
    notice: {
      color: palette.text,
      backgroundColor: palette.raised,
      borderLeftWidth: 3,
      borderLeftColor: palette.lavender,
      borderRadius: 12,
      padding: 15,
      lineHeight: 22,
    },
    segmented: {
      backgroundColor: palette.field,
      borderRadius: 12,
      flexDirection: "row",
      padding: 4,
    },
    segment: {
      flex: 1,
      minHeight: 42,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: 9,
      padding: 8,
    },
    segmentActive: { backgroundColor: palette.raised },
    segmentTextActive: {
      color: palette.lavender,
      fontSize: 13,
      fontWeight: "600",
    },
    mapSearchToggle: {
      flexDirection: "row",
      alignItems: "center",
      gap: 10,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
      padding: 10,
      minHeight: 52,
    },
    searchCard: { gap: 10 },
    searchInput: {
      backgroundColor: palette.surface,
      borderRadius: 16,
      color: palette.text,
      borderColor: palette.border,
      borderWidth: 1,
      padding: 14,
      minHeight: 50,
      fontSize: 15,
    },
    empty: {
      padding: 24,
      backgroundColor: palette.surface,
      borderRadius: 22,
      gap: 12,
      alignItems: "flex-start",
      borderWidth: 1,
      borderColor: palette.border,
    },
    emptyMark: { color: palette.lavender, fontSize: 36, marginBottom: 8 },
    step: {
      color: palette.lavender,
      fontSize: 11,
      fontWeight: "600",
      letterSpacing: 1.5,
    },
    choice: {
      minHeight: 44,
      padding: 12,
      borderRadius: 13,
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      backgroundColor: palette.field,
      borderWidth: 1,
      borderColor: palette.border,
    },
    choiceSelected: {
      borderColor: palette.lavender,
      backgroundColor: palette.raised,
    },
    price: { color: palette.lavender, fontSize: 17, fontWeight: "600" },
    badge: {
      color: palette.lavender,
      fontSize: 12,
      fontWeight: "500",
      lineHeight: 20,
    },
    dateRow: { gap: 8, paddingVertical: 4 },
    dateChip: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 14,
      padding: 12,
      gap: 3,
      minWidth: 78,
      alignItems: "center",
    },
    timeChip: {
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 12,
      minWidth: 76,
      padding: 13,
      alignItems: "center",
    },
    amount: { color: palette.lavender, fontSize: 32, fontWeight: "600" },
  }),
);

function ExpertChoice({
  staff,
  active,
  choose,
  busy,
  compare,
  run,
}: {
  staff: MvpCatalog["staff"];
  active: string;
  choose: (id: string) => void;
  busy: boolean;
  compare: (() => ReturnType<typeof readPublishedBooking>) | undefined;
  run: (f: () => Promise<void>) => Promise<void>;
}) {
  const palette = useOrzellPalette();
  const [publication, set] =
    useState<Awaited<ReturnType<typeof readPublishedBooking>>>();
  const [order, sort] = useState<serviceMatch.ExpertOrder>("default");
  const options = serviceMatch.orderExperts(
    publication?.professionals.filter((p) =>
      staff.some((s) => s.id === p.id),
    ) ?? [],
    order,
  );
  const ranked =
    order === "default"
      ? staff
      : [...staff].sort((a, b) => {
          const index = (id: string) => {
            const i = options.findIndex((x) => x.id === id);
            return i < 0 ? options.length : i;
          };
          return index(a.id) - index(b.id);
        });
  return (
    <View style={{ gap: 8 }}>
      {compare && staff.length > 1 && (
        <ActionButton
          title={
            publication
              ? "Fiyatları ve süreleri yenile"
              : "Uzman fiyatlarını ve sürelerini karşılaştır"
          }
          disabled={busy}
          onPress={() =>
            void run(async () => {
              set(undefined);
              sort("default");
              set(await compare());
            })
          }
        />
      )}
      {publication === null && <Text>Karşılaştırma bilgisi alınamadı.</Text>}
      {options.length > 1 && (
        <>
          <ActionButton
            title={(order === "price" ? "✓ " : "") + "En düşük fiyat"}
            disabled={busy}
            onPress={() => sort("price")}
          />
          <ActionButton
            title={(order === "duration" ? "✓ " : "") + "En kısa işlem süresi"}
            disabled={busy}
            onPress={() => sort("duration")}
          />
        </>
      )}
      {publication && (
        <Text>
          Yayınlanan hizmet tarifesi. Saat uygunluğu ve kesin tutar seçimden
          sonra kontrol edilir.
        </Text>
      )}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {ranked.map((person) => {
          const quote = options.find((x) => x.id === person.id);
          const selected = person.id === active;
          return (
            <Pressable
              key={person.id}
              accessibilityRole="button"
              accessibilityLabel={person.displayName}
              aria-pressed={selected}
              accessibilityState={{ selected, disabled: busy }}
              disabled={busy}
              onPress={() => choose(person.id)}
              style={{
                flexBasis: 132,
                flexGrow: 1,
                minHeight: 54,
                padding: 10,
                gap: 5,
                borderWidth: 1,
                borderRadius: 13,
                borderColor: selected ? palette.lavender : palette.border,
                backgroundColor: selected ? palette.raised : palette.field,
              }}
            >
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 7 }}
              >
                <StudioIcon name="customers" size={17} />
                <Text style={{ flex: 1, fontSize: 14, fontWeight: "600" }}>
                  {person.displayName}
                </Text>
                {selected && <Text aria-hidden>✓</Text>}
              </View>
              {quote && publication && (
                <Text style={{ color: palette.muted, fontSize: 13 }}>
                  {formatPrice(quote.price, publication.service.currency)} ·{" "}
                  {quote.durationMinutes} dk
                </Text>
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function InventoryWorkspace({
  busy,
  retail,
  children,
}: {
  busy: boolean;
  retail: ReactNode;
  children: ReactNode;
}) {
  const styles = useAppStyles();
  const [sales, showSales] = useState(false);
  const active = !!retail && sales;
  return (
    <>
      {retail && (
        <View accessibilityRole="tablist" style={styles.segmented}>
          {["Stok", "Satış ve siparişler"].map((label, i) => {
            const selected = active === (i === 1);
            return (
              <Pressable
                key={label}
                accessibilityRole="tab"
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => showSales(i === 1)}
                style={[
                  styles.segment,
                  { minHeight: 44 },
                  selected && styles.segmentActive,
                ]}
              >
                <Text
                  style={selected ? styles.segmentTextActive : styles.small}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
      <View style={active ? { display: "none" } : undefined}>{children}</View>
      {retail && (
        <View style={active ? undefined : { display: "none" }}>{retail}</View>
      )}
    </>
  );
}
