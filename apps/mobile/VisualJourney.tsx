import { VisualAdmission } from "./visual-admission";
import {
  activeWindow,
  validSession,
  canAnalyze,
  scheduleVisualExpiry,
} from "./visual-session-guard";
import { activeConsultations, activePhotoConsents } from "./visual-history";
import {
  confirmWithdrawal,
  confirmUnusedPhotoDiscard,
  readReusableVisualConsent,
  photoTransferWindow,
  withUploadConsent,
} from "./visual-upload-consent";
import { VisualExpertOptionsCard } from "./VisualExpertOptionsCard";
import { PlanDiscovery, type BrowsePlan } from "./PlanDiscovery";
import { withCurrentPlan, withMatchedService } from "./report-action";
import { reportServiceTerm } from "./care-catalog";
import { ReportPhoto } from "./ReportPhoto";
import { DesiredLookCard } from "./DesiredLookCard";
import { VisualFindingsCard } from "./VisualFindingsCard";
import type { ReactNode } from "react";
import { AppText as Text, createThemedStyles, useOrzellPalette } from "./ui";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { ApiError, REUSABLE_VISUAL_NOTICE } from "@beauty-platform/types";
import { StudioIcon } from "./StudioIcon";
import {
  readVisualMatches,
  readVisualMatchingStatus,
} from "./visual-matching-view";
import {
  areaCapability,
  unchangedPhotoPolicy,
  areaReadinessMessage,
  closedAreaReadiness,
  readAreaReadiness,
  visibleVisualReport,
  type AreaReadiness,
} from "./visual-report-view";
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import {
  CameraSettingsRequired,
  pickVisualPhoto,
  scopedVisualConsent,
  scopedVisualPhoto,
  type VisualPhotoSource,
} from "./visual-photo-picker";
import {
  checkConsultationFrame,
  PhotoPreparationError,
  prepareWebPhoto,
} from "./photo-upload";
import type {
  MvpApiClient,
  MvpCatalog,
  MvpVisualSession,
  MvpVisualSessionSummary,
  PhotoCapability,
  ReusableVisualConsent,
  SemanticMatches,
  VisualMatchingStatus,
  VisualArea,
} from "@beauty-platform/types";

const areaDetails = {
  HAIR: {
    label: "Saç",
    photo:
      "Saç diplerinden uçlara kadar kadraja al. Gün ışığında, filtresiz ve net bir fotoğraf seç. Yüzünün görünmesi gerekmiyor.",
  },
  SKIN: {
    label: "Cilt",
    photo:
      "Yalnızca değerlendirmek istediğin cilt alanını, eşit ışıkta ve filtresiz çek. Kimlik bilgilerini kadraja alma.",
  },
  NAIL: {
    label: "Tırnak",
    photo:
      "Yalnızca tırnaklarını ve yakın çevresini, eşit gün ışığında ve filtresiz kadraja al.",
  },
} as const;
type ReadinessSnapshot = { checking: boolean; areas: AreaReadiness };
export function VisualReadiness({
  api,
  busy,
  run,
  children,
}: {
  api: MvpApiClient;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
  children: (readiness: ReadinessSnapshot | null) => ReactNode;
}) {
  const [snapshot, setSnapshot] = useState<ReadinessSnapshot | null>(null);
  const revision = useRef(0);
  const styles = useStyles();
  const palette = useOrzellPalette();
  useEffect(
    () => () => {
      revision.current++;
    },
    [],
  );
  async function refresh() {
    const request = ++revision.current;
    // Invalidate old admission notices and acknowledgements while fetching.
    setSnapshot({ checking: true, areas: closedAreaReadiness() });
    try {
      const areas = await readAreaReadiness(api);
      if (request === revision.current) setSnapshot({ checking: false, areas });
    } catch (error) {
      if (request === revision.current) {
        setSnapshot({ checking: false, areas: closedAreaReadiness() });
        throw error;
      }
    }
  }
  return (
    <>
      <Pressable
        accessibilityRole="button"
        disabled={busy || snapshot?.checking === true}
        accessibilityState={{
          disabled: busy || snapshot?.checking === true,
          busy: snapshot?.checking === true,
        }}
        onPress={() => void run(refresh)}
        style={
          snapshot && !snapshot.checking
            ? {
                padding: 12,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: palette.border,
                backgroundColor: palette.surface,
              }
            : styles.button
        }
      >
        <Text
          style={
            snapshot && !snapshot.checking
              ? {
                  color: palette.lavender,
                  textAlign: "center",
                  fontWeight: "600",
                }
              : styles.white
          }
        >
          {snapshot?.checking
            ? "Analiz durumları kontrol ediliyor…"
            : snapshot
              ? "Üç alanın durumunu yenile"
              : "Saç, cilt ve tırnak durumunu kontrol et"}
        </Text>
      </Pressable>
      {snapshot && !snapshot.checking && (
        <View
          style={styles.reportCard}
          accessibilityLabel="Saç, cilt ve tırnak durumları"
        >
          {(["HAIR", "SKIN", "NAIL"] as const).map((area) => (
            <View
              key={area}
              style={{
                flexDirection: "row",
                alignItems: "center",
                marginVertical: 5,
              }}
            >
              <View style={{ width: 58 }}>
                <Text style={{ fontWeight: "700", color: palette.text }}>
                  {areaDetails[area].label}
                </Text>
              </View>
              <Text style={[styles.reportMeta, { flex: 1 }]}>
                {areaReadinessMessage(snapshot.areas[area])}
              </Text>
            </View>
          ))}
        </View>
      )}
      {children(snapshot)}
    </>
  );
}

export function VisualJourney({
  area = "HAIR",
  readiness,
  fields,
  api,
  intent,
  target,
  busy,
  run,
  report,
  choose,
  restoreContext,
  children,
  onReportClosed,
  onPlan,
  onCategories,
  browse,
  onPassport,
  onExplore,
  focusReport,
}: {
  children?: ReactNode;
  area?: VisualArea;
  readiness?: ReadinessSnapshot | null;
  fields?: ReactNode;
  onReportClosed: () => void;
  onPlan: (step: string) => void;
  onCategories: () => void;
  browse: BrowsePlan;
  onPassport: (section: "history" | "photos") => void;
  onExplore: (query: string) => void;
  focusReport: () => void;

  api: MvpApiClient;
  intent: string;
  target: string;
  busy: boolean;
  restoreContext: (intent: string, target: string) => void;
  run: (action: () => Promise<void>) => Promise<void>;
  report: (error: unknown) => void;
  choose: (
    catalog: MvpCatalog,
    serviceId: string,
    staffId?: string,
  ) => Promise<void>;
}) {
  const detail = areaDetails[area];
  const query = area === "HAIR" ? "" : "?area=" + area;
  const styles = useStyles();
  const palette = useOrzellPalette();
  const [capability, setCapability] = useState<PhotoCapability | null>(null);
  const [accepted, setAccepted] = useState(false);
  const capabilityRequest = useRef(0);
  useEffect(() => {
    if (readiness === undefined) return;
    capabilityRequest.current++;
    setAccepted(false);
    setCapability(
      !readiness || readiness.checking
        ? null
        : areaCapability(readiness.areas[area], area),
    );
  }, [readiness, area]);
  const [consentId, setConsentId] = useState("");
  const [reusableGrant, setReusableGrant] =
    useState<ReusableVisualConsent | null>(null);
  const reusablePolicy =
    capability?.available === true &&
    capability.policy?.notice.includes(REUSABLE_VISUAL_NOTICE) === true;
  const policyVersion = capability?.policy?.version;
  const policyNotice = capability?.policy?.notice;
  const policyRetention = capability?.policy?.retentionHours;
  const grantActive =
    reusablePolicy &&
    reusableGrant?.area === area &&
    reusableGrant.policyVersion === policyVersion &&
    activeWindow(reusableGrant.expiresAt);
  const [grantChecking, setGrantChecking] = useState(false);
  const [grantReadError, setGrantReadError] = useState(false);
  const [grantRefresh, setGrantRefresh] = useState(0);
  useEffect(() => {
    setReusableGrant(null);
    setGrantReadError(false);
    if (!reusablePolicy || !policyVersion) {
      setGrantChecking(false);
      return;
    }
    let active = true;
    setGrantChecking(true);
    void api
      .request<unknown>("/mvp/v1/photos/consents/current?area=" + area)
      .then((raw) => {
        if (!active) return;
        setReusableGrant(readReusableVisualConsent(raw, area, policyVersion));
      })
      .catch(() => {
        if (active) {
          setReusableGrant(null);
          setGrantReadError(true);
        }
      })
      .finally(() => {
        if (active) setGrantChecking(false);
      });
    return () => {
      active = false;
    };
  }, [
    api,
    area,
    reusablePolicy,
    policyVersion,
    policyNotice,
    policyRetention,
    grantRefresh,
  ]);
  useEffect(() => {
    if (!reusableGrant) return;
    return scheduleVisualExpiry(reusableGrant.expiresAt, () =>
      setReusableGrant(null),
    );
  }, [reusableGrant]);
  const [session, setSession] = useState<MvpVisualSession | null>(null);
  const [unconfirmed, setUnconfirmed] = useState<string>();
  const [reportOpen, setReportOpen] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const [consultations, setConsultations] = useState<
    MvpVisualSessionSummary[] | null
  >(null);
  const [matches, setMatches] = useState<SemanticMatches | null>(null);
  const [refreshRevision, setRefreshRevision] = useState<string | null>(null);
  const [savedMatching, setSavedMatching] =
    useState<VisualMatchingStatus["status"]>("NOT_REQUESTED");
  const [matchRead, setMatchRead] = useState<"ready" | "loading" | "error">(
    "ready",
  );
  const [matchingState, setMatchingState] = useState<
    "checking" | "available" | "unavailable" | "error"
  >("checking");
  const [matchingRefresh, setMatchingRefresh] = useState(0);
  const [message, setMessage] = useState("");
  const [uploadMessage, setUploadMessage] = useState<
    string | CameraSettingsRequired
  >("");
  const [withdrawing, setWithdrawing] = useState(false);
  const withdrawalPending = useRef(false);
  function revoke(id: string) {
    return confirmWithdrawal(() =>
      api.request(`/mvp/v1/photos/consents/${id}/withdraw`, "POST"),
    );
  }
  const [targetRevision, setTargetRevision] = useState(0);
  const [activeConsents, setActiveConsents] = useState<
    Array<{ id: string; expiresAt: string; purpose?: "DESIRED_LOOK" }>
  >([]);
  useEffect(() => {
    const expiry = Math.min(
      ...[...(consultations ?? []), ...activeConsents].map((row) =>
        Date.parse(row.expiresAt),
      ),
    );
    if (!Number.isFinite(expiry)) return;
    const timer = setTimeout(
      () => {
        const now = Date.now();
        setConsultations(
          (rows) =>
            rows?.filter((row) => Date.parse(row.expiresAt) > now) ?? null,
        );
        setActiveConsents((rows) =>
          rows.filter((row) => Date.parse(row.expiresAt) > now),
        );
      },
      Math.min(2147483647, Math.max(0, expiry - Date.now() + 1)),
    );
    return () => clearTimeout(timer);
  }, [consultations, activeConsents]);
  const generation = useRef(0);
  const reportVisibility = useRef(0);
  const matchingRequest = useRef<{
    key: string;
    completed: boolean;
  } | null>(null);
  const clearMatches = useCallback(() => {
    matchingRequest.current = null;
    setMatches(null);
    setRefreshRevision(null);
    setSavedMatching("NOT_REQUESTED");
    setMatchRead("ready");
  }, []);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        reportVisibility.current++;
        setReportOpen(false);
      }
    });
    return () => listener.remove();
  }, []);
  useEffect(() => {
    if (!session) return;
    return scheduleVisualExpiry(session.expiresAt, () => {
      generation.current++;
      setSession(null);
      setAnswers([]);
      clearMatches();
      setConsultations(
        (current) => current?.filter((item) => item.id !== session.id) ?? null,
      );
      setMessage(
        "Danışmanlığın süresi doldu. Kayıtlı analiz ve öneriler artık gösterilmiyor.",
      );
    });
  }, [session?.id, session?.expiresAt, clearMatches]);
  const reportCapabilityError = useEffectEvent((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) report(error);
  });
  const matchingAvailable = useCallback(async () => {
    if (area !== "HAIR") return false;
    const value = await api.request<{
      enabled?: boolean;
      matching?: { semanticVectorAvailable?: boolean };
    }>("/mvp/v1/capabilities");
    return (
      value.enabled === true && value.matching?.semanticVectorAvailable === true
    );
  }, [api, area]);
  useEffect(() => {
    if (session?.status !== "PLAN") return;
    let active = true;
    setMatchingState("checking");
    void matchingAvailable().then(
      (available) => {
        if (!active) return;
        setMatchingState(available ? "available" : "unavailable");
      },
      (error: unknown) => {
        if (!active) return;
        setMatchingState("error");
        reportCapabilityError(error);
      },
    );
    return () => {
      active = false;
    };
    // Capability reads never start analysis or a paid matching request.
  }, [
    matchingAvailable,
    clearMatches,
    session?.id,
    session?.status,
    matchingRefresh,
  ]);
  async function restoreMatches(id: string, epoch: number) {
    if (area !== "HAIR") return;
    setMatchRead("loading");
    try {
      const value = readVisualMatchingStatus(
        await api.request<unknown>(`/mvp/v1/visual/sessions/${id}/matches`),
      );
      if (epoch !== generation.current) return;
      setMatches(value.result);
      setRefreshRevision(value.refreshRevision ?? null);
      setSavedMatching(value.status);
      setMatchRead("ready");
    } catch (error) {
      if (epoch !== generation.current) return;
      setRefreshRevision(null);
      setMatches(null);
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        clearMatches();
        setSession(null);
        setAnswers([]);
      }
      setMatchRead("error");
      throw error;
    }
  }
  async function refreshMatches() {
    if (
      area !== "HAIR" ||
      !session ||
      !refreshRevision ||
      matches?.status !== "NO_MATCH"
    )
      return;
    const epoch = generation.current;
    const key = `${epoch}:${session.id}:refresh:${refreshRevision}`;
    if (matchingRequest.current?.key === key) return;
    const request = { key, completed: false };
    matchingRequest.current = request;
    try {
      if (!(await matchingAvailable())) {
        setMatchingState("unavailable");
        return;
      }
      if (epoch !== generation.current) return;
      setMatchRead("loading");
      const value = readVisualMatchingStatus(
        await api.request<unknown>(
          `/mvp/v1/visual/sessions/${session.id}/matches/refresh`,
          "POST",
          {
            expectedRevision: refreshRevision,
            requestId: `refresh-${Date.now()}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`,
          },
          { timeoutMs: 30000 },
        ),
      );
      if (epoch !== generation.current || matchingRequest.current !== request)
        return;
      request.completed = true;
      setMatches(value.result);
      setSavedMatching(value.status);
      setRefreshRevision(value.refreshRevision ?? null);
      setMatchRead("ready");
    } catch (error) {
      if (epoch !== generation.current) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        clearMatches();
        setSession(null);
        setAnswers([]);
        throw error;
      }
      // Recover authoritative state with a GET; never retry the paid POST.
      await restoreMatches(session.id, epoch);
      if (!(error instanceof ApiError && error.status === 409)) throw error;
    } finally {
      if (matchingRequest.current === request) matchingRequest.current = null;
    }
  }
  const button = (
    label: string,
    action: () => Promise<void>,
    secondary = false,
    shortLabel = label,
  ) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={busy || withdrawing}
      style={[styles.button, secondary && { backgroundColor: palette.raised }]}
      onPress={() => void run(action)}
    >
      <Text
        style={[
          styles.white,
          secondary && { color: palette.lavender, fontSize: 13 },
        ]}
      >
        {shortLabel}
      </Text>
    </Pressable>
  );
  const [admission] = useState(() => new VisualAdmission());
  async function analyze() {
    if (!session || unconfirmed === session.id) return;
    if (
      !canAnalyze(session, area, answers) ||
      (session.status === "NEEDS_INFORMATION" && !currentReport)
    ) {
      setMessage("Tüm soruları yanıtla veya analiz durumunu yenile.");
      return;
    }
    const epoch = generation.current;
    const visibility = reportVisibility.current;
    const policyEpoch = capabilityRequest.current;
    const current = () =>
      generation.current === epoch &&
      visibility === reportVisibility.current &&
      policyEpoch === capabilityRequest.current &&
      (!AppState.currentState || AppState.currentState === "active");
    let submitted = false;
    try {
      const blocked = await admission.run(
        api,
        area,
        session,
        answers,
        current,
        async () => {
          submitted = true;
          await submitAnalysis(session, epoch, visibility);
        },
      );
      if (blocked && current()) {
        setReportOpen(false);
        setMessage(blocked);
      }
    } catch (error) {
      if (
        !submitted &&
        current() &&
        error instanceof ApiError &&
        [401, 403, 404].includes(error.status)
      )
        denyReport();
      throw error;
    }
  }
  async function submitAnalysis(
    session: MvpVisualSession,
    epoch: number,
    visibility: number,
  ) {
    let next: MvpVisualSession;
    try {
      next = await api.request<MvpVisualSession>(
        `/mvp/v1/visual/sessions/${session.id}/analyze`,
        "POST",
        {
          answers:
            session.status === "NEEDS_INFORMATION"
              ? answers.map((answer) => answer.trim())
              : [],
          area,
          expectedAttempt: session.attempts,
        },
        { timeoutMs: 45000 },
      );
    } catch (error) {
      if (generation.current !== epoch) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        denyReport();
        throw error;
      }
      if (error instanceof ApiError && [400, 422, 429].includes(error.status))
        throw error;
      // A timed out POST may already have started a billable analysis.
      // Require an authenticated read before enabling another attempt.
      setUnconfirmed(session.id);
      setReportOpen(false);
      clearMatches();
      return;
    }
    if (generation.current !== epoch) return;
    if (
      !validSession(next, area, session) ||
      next.attempts !== session.attempts + 1
    ) {
      denyReport();
      return;
    }
    setSession(next);
    setReportOpen(
      next.status === "NEEDS_INFORMATION" &&
        visibility === reportVisibility.current,
    );
    setAnswers([]);
    clearMatches();
  }
  async function refreshSession(reveal: boolean) {
    if (!session) return;
    const epoch = generation.current;
    const visibility = reportVisibility.current;
    setReportOpen(false);
    try {
      const next = await api.request<MvpVisualSession>(
        `/mvp/v1/visual/sessions/${session.id}${query}`,
      );
      if (epoch !== generation.current) return;
      if (!validSession(next, area, session)) {
        setSession(null);
        setAnswers([]);
        clearMatches();
        throw new Error("Danışmanlık kaydı doğrulanamadı.");
      }
      setUnconfirmed(undefined);
      setSession(next);
      if (
        next.attempts !== session.attempts ||
        next.status !== session.status
      ) {
        setAnswers([]);
        clearMatches();
      }
      const visible = visibleVisualReport(next, Date.now(), area);
      if (
        visible &&
        (reveal || next.status === "NEEDS_INFORMATION") &&
        visibility === reportVisibility.current &&
        (!AppState.currentState || AppState.currentState === "active")
      )
        setReportOpen(true);
      if (!reveal && next.status === "PLAN" && visible)
        await restoreMatches(next.id, epoch);
    } catch (error) {
      if (epoch !== generation.current) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
        setSession(null);
        setAnswers([]);
        clearMatches();
        setConsultations(
          (current) =>
            current?.filter((item) => item.id !== session.id) ?? null,
        );
        setMessage("Danışmanlık raporuna erişim doğrulanamadı.");
      }
      throw error;
    }
  }

  function denyReport() {
    generation.current++;
    reportVisibility.current++;
    setReportOpen(false);
    setSession(null);
    setAnswers([]);
    clearMatches();
    setConsultations(null);
    setAccepted(false);
    setMessage("Rapor erişimi doğrulanamadı. Güncel izinlerini kontrol et.");
  }
  const verifiedReport = visibleVisualReport(session, Date.now(), area);
  const currentReport = reportOpen ? verifiedReport : null;
  const serviceArea =
    area === "HAIR" ? "hair" : area === "SKIN" ? "skin" : "nail";
  const discoveryTerm =
    currentReport?.status === "PLAN"
      ? reportServiceTerm(serviceArea, currentReport.searchQuery)
      : undefined;
  async function fromCurrentPlan(action: () => void) {
    if (!session || currentReport?.status !== "PLAN" || busy || withdrawing)
      return;
    const epoch = generation.current,
      visibility = reportVisibility.current;
    await withCurrentPlan(
      api,
      session,
      area,
      () =>
        epoch === generation.current &&
        visibility === reportVisibility.current &&
        (!AppState.currentState || AppState.currentState === "active"),
      denyReport,
      action,
    );
  }
  const focusCurrent = useEffectEvent(focusReport);
  const closeDenied = useEffectEvent(denyReport);
  const closeDraft = useEffectEvent(onReportClosed);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (!currentReport && wasOpen.current) closeDraft();
    wasOpen.current = !!currentReport;
  }, [currentReport]);
  useEffect(() => {
    if (!currentReport || !session) return;
    focusCurrent();
    const epoch = generation.current;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    // Only while visible, verify continued access without starting another analysis.
    const snapshot = session;
    async function check(id: string, attempts: number, status: string) {
      try {
        const fresh = await api.request<MvpVisualSession>(
          "/mvp/v1/visual/sessions/" + encodeURIComponent(id) + query,
        );
        if (!live || generation.current !== epoch) return;
        if (
          !validSession(fresh, area, snapshot) ||
          fresh.attempts !== attempts ||
          fresh.status !== status ||
          Date.parse(fresh.expiresAt) !== Date.parse(snapshot.expiresAt)
        ) {
          closeDenied();
          return;
        }
        timer = setTimeout(() => void check(id, attempts, status), 30000);
      } catch {
        if (live && generation.current === epoch) closeDenied();
      }
    }
    timer = setTimeout(
      () => void check(session.id, session.attempts, session.status),
      30000,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [session, currentReport, api, area, query]);
  async function selectAndUpload(source: VisualPhotoSource) {
    const policy = capability?.policy;
    if (
      !capability?.available ||
      !policy ||
      (!accepted && !grantActive) ||
      grantChecking ||
      (reusablePolicy && grantReadError) ||
      !intent.trim() ||
      !target.trim()
    ) {
      setMessage("İsteğinizi ve hedefinizi yazıp izin metnini onaylayın.");
      return;
    }
    const epoch = ++generation.current;
    const policyEpoch = capabilityRequest.current;
    const current = () =>
      epoch === generation.current && policyEpoch === capabilityRequest.current;
    setMessage("");
    setUploadMessage("");
    let cleanup: (() => void) | undefined;
    let withdrawalUnconfirmed = false;
    let reusableAttempt = false;
    let visible: (() => boolean) | undefined;
    const canContinue = () => current() && !!visible?.();
    try {
      const result = await pickVisualPhoto(
        ImagePicker,
        source,
        Platform.OS,
        current,
      );
      if (!result || !current()) return;
      if (result.canceled || !result.assets[0]) {
        setUploadMessage("Fotoğraf seçimi iptal edildi.");
        return;
      }
      visible = photoTransferWindow(
        reportVisibility,
        () => AppState.currentState,
      );
      const asset = result.assets[0];
      checkConsultationFrame(asset.width, asset.height);
      setUploadMessage("Fotoğraf hazırlanıyor…");
      const form = new FormData();
      if (Platform.OS === "web") {
        const jpeg = await prepareWebPhoto(asset, {
          requireConsultationFrame: true,
        });
        form.append("photo", jpeg, "photo.jpg");
      } else {
        const { prepareDevicePhoto, appendDevicePhoto } =
          await import("./native-photo-expo");
        const photo = await prepareDevicePhoto(asset, undefined, {
          requireConsultationFrame: true,
        });
        cleanup = photo.cleanup;
        appendDevicePhoto(form, photo);
      }
      if (!canContinue()) return;
      setUploadMessage("Fotoğraf izni kontrol ediliyor…");
      const fresh = areaCapability(
        await api.request("/mvp/v1/photos/policy?area=" + area),
        area,
      );
      if (!canContinue()) return;
      if (!unchangedPhotoPolicy(policy, fresh, area)) {
        setAccepted(false);
        setCapability(fresh);
        setUploadMessage("");
        setMessage(
          fresh.available
            ? "İzin koşulları değişti. Fotoğraf gönderilmedi. Yeni metni inceleyip yeniden izin verin."
            : "Fotoğraf gönderilmedi. " + areaReadinessMessage(fresh),
        );
        return;
      }
      setSession(null);
      setConsultations(null);
      clearMatches();
      setAnswers([]);
      // Recheck the exact durable grant on the server. The old single-use
      // flow remains unchanged; never upgrade it or implicitly grant consent.
      const existing = grantActive ? reusableGrant : null;
      setConsentId("");
      setAccepted(false);
      if (!canContinue()) return;
      const consent = existing
        ? readReusableVisualConsent(
            await api.request<unknown>(
              "/mvp/v1/photos/consents/current?area=" + area,
            ),
            area,
            policy.version,
          )
        : await api.request<{
            id: string;
            area?: string;
            expiresAt: string;
            policyVersion?: string;
            reusable?: boolean;
          }>("/mvp/v1/photos/consents", "POST", {
            policyVersion: policy.version,
            area,
            accepted: true,
            ...(reusablePolicy
              ? { reusable: true, acceptedNotice: policy.notice }
              : {}),
          });
      if (existing && (!consent || consent.id !== existing.id)) {
        if (current()) {
          setReusableGrant(null);
          setUploadMessage(
            "İzin artık geçerli değil. Fotoğraf gönderilmedi; izin koşullarını yeniden kontrol edin.",
          );
        }
        return;
      }
      if (!consent) return;
      if (!scopedVisualConsent(consent, area, policy.version)) {
        if (!canContinue()) return;
        setUploadMessage("");
        setMessage(
          detail.label + " analizi izni doğrulanamadı. Fotoğraf gönderilmedi.",
        );
        return;
      }
      const reusable = consent.reusable === true && reusablePolicy;
      reusableAttempt = reusable;
      if (reusablePolicy && !reusable) {
        if (current())
          setMessage(
            "Yeniden kullanılabilir izin doğrulanamadı. Fotoğraf gönderilmedi.",
          );
        return;
      }
      if (reusable && current())
        setReusableGrant(
          readReusableVisualConsent({ consent }, area, policy.version),
        );
      let uploadedPhotoId: string | undefined;
      let uploadStarted = false;
      const next = await withUploadConsent(
        async () => {
          if (!current()) return null;
          setConsentId(consent.id);
          if (!canContinue()) return null;
          if (!activeWindow(consent.expiresAt)) return null;
          setUploadMessage("Fotoğraf yükleniyor…");
          uploadStarted = true;
          const photo = await api.request<{
            id: string;
            area: VisualArea;
            expiresAt: string;
          }>(`/mvp/v1/photos/upload/${consent.id}?area=${area}`, "POST", form, {
            multipart: true,
            timeoutMs: 45000,
          });
          if (scopedVisualPhoto(photo, area)) uploadedPhotoId = photo.id;
          if (
            !canContinue() ||
            !scopedVisualPhoto(photo, area) ||
            !activeWindow(photo.expiresAt) ||
            Date.parse(photo.expiresAt) > Date.parse(consent.expiresAt)
          )
            return null;
          const next = await api.request<MvpVisualSession>(
            "/mvp/v1/visual/sessions",
            "POST",
            { area, photoId: photo.id, intent, target },
          );
          return canContinue() &&
            validSession(next, area) &&
            next.status === "CREATED" &&
            Date.parse(next.expiresAt) <= Date.parse(photo.expiresAt)
            ? next
            : null;
        },
        async () => {
          if (!reusable) return revoke(consent.id);
          if (uploadStarted && !uploadedPhotoId)
            throw new Error("Yeni fotoğrafın durumu belirsiz.");
          if (uploadedPhotoId)
            await confirmUnusedPhotoDiscard(() =>
              api.request(
                "/mvp/v1/photos/" + uploadedPhotoId + "/discard-unused",
                "POST",
              ),
            );
        },
        () => {
          if (current() && !reusable) setConsentId("");
        },
        () => {
          withdrawalUnconfirmed = true;
        },
      );
      if (!canContinue()) return;
      if (!next) {
        setUploadMessage(
          withdrawalUnconfirmed
            ? reusableAttempt
              ? "Yeni fotoğrafın durumu doğrulanamadı. Önceki izinler korunuyor; İzinlerim ve danışmanlık kayıtlarını kontrol edin."
              : "İznin geri çekildiği doğrulanamadı. Fotoğraf iznimi geri çek seçeneğini tekrar kullanın."
            : "",
        );
        denyReport();
        return;
      }
      setSession(next);
      setUploadMessage("Fotoğraf kaydedildi. Analizi başlatabilirsiniz.");
    } catch (error) {
      if (!current()) return;
      if (withdrawalUnconfirmed)
        setMessage(
          reusableAttempt
            ? "Yeni fotoğrafın durumu doğrulanamadı. Önceki izinler korunuyor; kayıtlarını kontrol et."
            : "İznin geri çekildiği doğrulanamadı. Fotoğraf iznimi geri çek seçeneğini tekrar kullanın.",
        );
      setUploadMessage(
        error instanceof CameraSettingsRequired
          ? error
          : error instanceof PhotoPreparationError
            ? error.message
            : error instanceof ApiError && error.status === 400
              ? "Fotoğraf uygun değil. Net, eşit aydınlatılmış, kısa kenarı en az 320 piksel bir kare seç."
              : "Fotoğraf yüklenemedi. Yeniden deneyin.",
      );
      if (!(error instanceof PhotoPreparationError)) throw error;
    } finally {
      cleanup?.();
      if (current() && visible && !visible()) {
        setAccepted(false);
        setUploadMessage(
          withdrawalUnconfirmed
            ? reusableAttempt
              ? "Yeni fotoğrafın durumu doğrulanamadı. Önceki izinler korunuyor."
              : "İznin geri çekildiği doğrulanamadı. Fotoğraf iznimi geri çek seçeneğini tekrar kullanın."
            : "Uygulama arka plana geçti. Devam etmek için fotoğrafı yeniden seçin.",
        );
      }
    }
  }
  return (
    <View style={styles.panel}>
      {!currentReport && (
        <>
          {children}
          {!capability && readiness === undefined && (
            <Text style={styles.reportMeta}>
              Fotoğraf seçmeden önce analiz durumunu kontrol edin.
            </Text>
          )}
          {readiness === undefined &&
            button(
              detail.label + " · Analiz durumunu kontrol et",
              async () => {
                const request = ++capabilityRequest.current;
                setAccepted(false);
                setCapability(null);
                const value = await api.request<PhotoCapability>(
                  "/mvp/v1/photos/policy?area=" + area,
                );
                if (request !== capabilityRequest.current) return;
                setCapability(areaCapability(value, area));
                setAccepted(false);
              },
              false,
              capability ? "Durumu yenile" : "Analiz durumunu kontrol et",
            )}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              {button(
                detail.label + " · Aktif danışmanlıklarım",
                async () => {
                  const epoch = generation.current;
                  setConsultations(null);
                  const value = await api.request<unknown>(
                    "/mvp/v1/visual/sessions" + query,
                  );
                  if (epoch === generation.current)
                    setConsultations(activeConsultations(value, area));
                },
                true,
                "Danışmanlıklarım",
              )}
            </View>
            <View style={{ flex: 1 }}>
              {button(
                detail.label + " · Fotoğraf izinlerim",
                async () => {
                  const epoch = generation.current;
                  setActiveConsents([]);
                  const rows = await api.request<unknown>(
                    "/mvp/v1/photos/consents" + query,
                  );
                  if (epoch === generation.current)
                    setActiveConsents(activePhotoConsents(rows, area));
                },
                true,
                "İzinlerim",
              )}
            </View>
          </View>
          {consultations?.length === 0 && (
            <Text>
              Aktif danışmanlığın bulunmuyor. Süresi dolan veya izni geri
              çekilen danışmanlıklar gösterilmez.
            </Text>
          )}
          {consultations?.map((item, index) => (
            <View key={item.id}>
              <Text>
                {item.intent} · {item.target}
              </Text>
              <Text>
                Son kullanım: {new Date(item.expiresAt).toLocaleString("tr-TR")}
              </Text>
              {button(`${index + 1}. danışmanlığı aç`, async () => {
                const epoch = ++generation.current;
                const visibility = reportVisibility.current;
                setReportOpen(false);
                setSession(null);
                setAnswers([]);
                clearMatches();
                const restored = await api.request<MvpVisualSession>(
                  `/mvp/v1/visual/sessions/${item.id}${query}`,
                );
                if (epoch !== generation.current) return;
                if (
                  restored.id !== item.id ||
                  !validSession(restored, area) ||
                  Date.parse(restored.expiresAt) > Date.parse(item.expiresAt)
                ) {
                  denyReport();
                  return;
                }
                restoreContext(item.intent, item.target);
                setConsentId(item.consentId);
                setUnconfirmed(undefined);
                setSession(restored);
                setReportOpen(
                  restored.status === "NEEDS_INFORMATION" &&
                    visibility === reportVisibility.current,
                );
                setAccepted(false);
                setUploadMessage("");
                setMessage("Kaydedilmiş danışmanlık açıldı.");
                if (
                  restored.status === "PLAN" &&
                  visibleVisualReport(restored, Date.now(), area)
                )
                  await restoreMatches(restored.id, epoch);
              })}
            </View>
          ))}
          {message ? <Text accessibilityRole="alert">{message}</Text> : null}
          {activeConsents
            .filter((consent) => consent.id !== consentId)
            .map((consent, index) => (
              <View key={consent.id}>
                <Text>
                  {consent.purpose === "DESIRED_LOOK"
                    ? "Hedef görünüm izni"
                    : "Fotoğraf izni"}{" "}
                  {index + 1} · Son kullanım:{" "}
                  {new Date(consent.expiresAt).toLocaleString("tr-TR")}
                </Text>
                {button(
                  `${consent.purpose === "DESIRED_LOOK" ? "Hedef görünüm izni" : "Fotoğraf izni"} ${index + 1} için geri çek`,
                  async () => {
                    try {
                      await revoke(consent.id);
                    } catch (error) {
                      setMessage(
                        "İznin geri çekildiği doğrulanamadı. İzinlerim listesini kontrol edin.",
                      );
                      throw error;
                    }
                    setReusableGrant((current) =>
                      current?.id === consent.id ? null : current,
                    );
                    setConsultations(
                      (current) =>
                        current?.filter(
                          (item) => item.consentId !== consent.id,
                        ) ?? null,
                    );
                    if (consent.purpose === "DESIRED_LOOK")
                      setTargetRevision((value) => value + 1);
                    setActiveConsents((current) =>
                      current.filter((c) => c.id !== consent.id),
                    );
                    setMessage(
                      "İzin geri çekildi. Erişim kapatıldı. Fiziksel silme bekleniyor.",
                    );
                  },
                )}
              </View>
            ))}
          {capability && !capability.available && (
            <Text style={styles.reportMeta}>
              Fotoğraf yükleme kapalı.
              {readiness === undefined
                ? " " + areaReadinessMessage(capability)
                : ""}
            </Text>
          )}
          {capability?.available && capability.policy && (
            <>
              {fields}
              <View style={styles.reportCard}>
                <Text accessibilityRole="header" style={styles.heading}>
                  {detail.label} fotoğrafını hazırla
                </Text>
                <Text style={styles.reportText}>{detail.photo}</Text>
                <Text style={styles.reportMeta}>
                  Küçük ve çok dar kareler, seçilen ve hazırlanan fotoğrafta
                  gönderimden önce cihazında kontrol edilir.
                </Text>
              </View>
              <Text>{capability.policy.notice}</Text>
              <Text>
                Azami saklama: {capability.policy.retentionHours} saat.
              </Text>
              {grantChecking ? (
                <Text>Geçerli hesap izni kontrol ediliyor…</Text>
              ) : reusablePolicy && grantReadError ? (
                <View style={styles.reportCard}>
                  <Text>
                    Mevcut izin doğrulanamadı. Fotoğraf gönderilmeden önce
                    tekrar kontrol edin.
                  </Text>
                  {button(
                    "Hesap iznini tekrar kontrol et",
                    async () => setGrantRefresh((n) => n + 1),
                    true,
                    "Tekrar kontrol et",
                  )}
                </View>
              ) : grantActive && reusableGrant ? (
                <View style={styles.reportCard}>
                  <Text style={styles.heading}>
                    Geçerli {detail.label.toLocaleLowerCase("tr-TR")} iznin var.
                  </Text>
                  <Text style={styles.reportMeta}>
                    Son geçerlilik:{" "}
                    {new Date(reusableGrant.expiresAt).toLocaleString("tr-TR")}.
                    Aynı amaçtaki yeni fotoğraflar için tekrar izin gerekmez.
                  </Text>
                  {reusableGrant.id !== consentId &&
                    button(
                      "Bu fotoğraf iznini geri çek",
                      async () => {
                        await revoke(reusableGrant.id);
                        setReusableGrant(null);
                        setAccepted(false);
                        setActiveConsents((rows) =>
                          rows.filter((row) => row.id !== reusableGrant.id),
                        );
                        setConsultations(
                          (rows) =>
                            rows?.filter(
                              (row) => row.consentId !== reusableGrant.id,
                            ) ?? null,
                        );
                        setMessage(
                          "İzin geri çekildi. Fotoğraflara erişim kapatıldı.",
                        );
                      },
                      true,
                      "İzni geri çek",
                    )}
                </View>
              ) : (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel={
                    detail.label +
                    " fotoğrafımın AI ile incelenmesine izin veriyorum"
                  }
                  accessibilityState={{
                    checked: accepted,
                    disabled: busy || withdrawing,
                  }}
                  aria-checked={accepted}
                  disabled={busy || withdrawing}
                  onPress={() => setAccepted(!accepted)}
                  style={styles.check}
                >
                  <Text>
                    {accepted ? "☑" : "☐"} {detail.label} fotoğrafımın AI ile
                    incelenmesine izin veriyorum
                  </Text>
                </Pressable>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {Platform.OS !== "web" && (
                  <View style={{ flexGrow: 1, flexBasis: 128 }}>
                    {button(
                      "İzinle kamerayı aç",
                      () => selectAndUpload("camera"),
                      false,
                      "Kamera",
                    )}
                  </View>
                )}
                <View style={{ flexGrow: 1, flexBasis: 128 }}>
                  {button(
                    "İzinle galeriden fotoğraf seç",
                    () => selectAndUpload("gallery"),
                    false,
                    "Galeri",
                  )}
                </View>
              </View>
              {uploadMessage ? (
                <Text
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                >
                  {typeof uploadMessage === "string"
                    ? uploadMessage
                    : uploadMessage.message}
                </Text>
              ) : null}
              {uploadMessage instanceof CameraSettingsRequired &&
                Platform.OS !== "web" &&
                button(
                  "Kamera izni için uygulama ayarlarını aç",
                  async () => {
                    const epoch = generation.current;
                    setAccepted(false);
                    setUploadMessage(
                      "Ayarları kontrol ettikten sonra izni onaylayıp yeniden fotoğraf seçin.",
                    );
                    try {
                      await Linking.openSettings();
                    } catch {
                      if (epoch === generation.current)
                        setUploadMessage(
                          "Ayarlar açılamadı. Cihaz ayarlarından ORZELL kamera iznini kontrol edin veya galeriden fotoğraf seçin.",
                        );
                    }
                  },
                  true,
                  "Ayarları aç",
                )}
            </>
          )}
        </>
      )}
      {session && (
        <>
          <View style={styles.reportHero}>
            <View style={styles.reportHeading}>
              <StudioIcon name="spark" size={23} />
              <Text accessibilityRole="header" style={styles.heading}>
                {detail.label} danışmanlığı
              </Text>
            </View>
            <Text style={styles.statusText}>
              {(
                {
                  CREATED: "Analize hazır",
                  RUNNING: "İşleniyor",
                  NEEDS_INFORMATION: "Yanıtın bekleniyor",
                  PLAN: verifiedReport
                    ? currentReport
                      ? detail.label + " bakım planın"
                      : "Rapor hazır"
                    : "Doğrulama gerekli",
                  FAILED: "Analiz tamamlanamadı",
                  REVOKED: "İzin geri çekildi",
                  EXPIRED: "Süresi doldu",
                } as Record<string, string>
              )[session.status] ?? "Yenileme gerekiyor"}
            </Text>
            {currentReport && (
              <>
                <Text style={styles.reportMeta}>
                  Yapay zekâ destekli {detail.label.toLocaleLowerCase("tr-TR")}{" "}
                  danışmanlığı ·{" "}
                  {new Date(session.expiresAt).toLocaleString("tr-TR")} tarihine
                  kadar erişilebilir.
                </Text>
                <ReportPhoto
                  key={session.id + "-" + session.attempts}
                  session={session}
                  api={api}
                  onDenied={denyReport}
                />
              </>
            )}
          </View>
          {verifiedReport && session.status === "PLAN" && (
            <DesiredLookCard
              key={session.id + "-" + session.attempts + "-" + targetRevision}
              session={session}
              api={api}
              choose={choose}
              parentBusy={busy || withdrawing}
              scope={() => {
                const epoch = generation.current,
                  visibility = reportVisibility.current;
                return () =>
                  epoch === generation.current &&
                  visibility === reportVisibility.current &&
                  (!AppState.currentState ||
                    AppState.currentState === "active");
              }}
            />
          )}
          {!currentReport &&
            button("Analiz durumunu yenile", () => refreshSession(false))}
          {verifiedReport &&
            (reportOpen
              ? button("Raporu gizle", async () => setReportOpen(false))
              : button("Raporu gör", () => refreshSession(true)))}
          {unconfirmed === session.id && (
            <Text accessibilityRole="alert">
              Analiz sonucu henüz doğrulanamadı. Yeni bir istek göndermeden önce
              analiz durumunu yenile.
            </Text>
          )}
          {session.attempts >= 3 &&
            ["FAILED", "NEEDS_INFORMATION"].includes(session.status) && (
              <Text accessibilityRole="alert">
                Bu fotoğraf için analiz hakkın doldu.
              </Text>
            )}
          {unconfirmed !== session.id &&
            session.attempts < 3 &&
            ["CREATED", "FAILED"].includes(session.status) &&
            button("Görsel analizi başlat", analyze)}
          {currentReport && (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {(["history", "photos"] as const).map((section) => (
                <Pressable
                  key={section}
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => onPassport(section)}
                  style={{
                    flex: 1,
                    minHeight: 60,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: palette.border,
                    backgroundColor: palette.raised,
                    padding: 6,
                  }}
                >
                  <StudioIcon
                    name={section === "history" ? "bookings" : "passport"}
                    size={17}
                  />
                  <Text
                    style={{
                      color: palette.lavender,
                      fontSize: 14,
                      fontWeight: "600",
                      textAlign: "center",
                    }}
                  >
                    {section === "history" ? "Bakım geçmişim" : "Önce / sonra"}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          {currentReport?.findings && (
            <VisualFindingsCard findings={currentReport.findings} />
          )}
          {currentReport && (
            <View style={styles.reportCard}>
              <View style={styles.reportHeading}>
                <StudioIcon name="passport" size={20} />
                <Text accessibilityRole="header" style={styles.heading}>
                  Görsel gözlemler
                </Text>
              </View>
              {!currentReport.observations.length && (
                <Text style={styles.reportMeta}>
                  Bu kayıtta ayrı bir gözlem yok.
                </Text>
              )}
              {currentReport.observations.map((line, i) => (
                <View key={`o-${i}`} style={styles.reportLine}>
                  <View style={styles.reportDot} />
                  <Text style={styles.reportText}>{line}</Text>
                </View>
              ))}
              {!!currentReport.limitations.length && (
                <View style={styles.limitations}>
                  <Text style={styles.reportMeta}>Değerlendirme sınırları</Text>
                  {currentReport.limitations.map((line, i) => (
                    <Text key={`l-${i}`} style={styles.limitationText}>
                      {line}
                    </Text>
                  ))}
                </View>
              )}
            </View>
          )}
          {["NEEDS_INFORMATION", "PLAN"].includes(session.status) &&
            !verifiedReport && (
              <Text accessibilityRole="alert">
                Güncel rapor doğrulanamadı. Analiz durumunu yenile.
              </Text>
            )}
          {session.status === "NEEDS_INFORMATION" &&
            session.attempts < 3 &&
            currentReport && (
              <>
                {currentReport.questions.map((question, i) => (
                  <View key={`${session.attempts}-${i}`}>
                    <Text>{question}</Text>
                    <TextInput
                      placeholderTextColor={palette.muted}
                      accessibilityLabel={`Danışmanlık yanıtı ${i + 1}`}
                      value={answers[i] ?? ""}
                      maxLength={500}
                      editable={!busy && !withdrawing}
                      style={styles.input}
                      onChangeText={(text) =>
                        setAnswers((current) => {
                          const next = [...current];
                          next[i] = text;
                          return next;
                        })
                      }
                    />
                  </View>
                ))}
                {session.attempts < 3 &&
                  unconfirmed !== session.id &&
                  button("Yanıtlarla analizi sürdür", analyze)}
              </>
            )}
          {session.status === "PLAN" && currentReport && (
            <>
              <View style={styles.reportCard}>
                <View style={styles.reportHeading}>
                  <StudioIcon name="bookings" size={20} />
                  <Text accessibilityRole="header" style={styles.heading}>
                    Önerilen danışmanlık planı
                  </Text>
                </View>
                {currentReport.steps.map((line, i) => (
                  <View key={`s-${i}`} style={styles.reportLine}>
                    <View style={styles.step}>
                      <Text style={styles.stepText}>{i + 1}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.reportText}>{line}</Text>
                      {line.length <= 220 && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={
                            String(i + 1) + ". adımı takvimde incele"
                          }
                          disabled={busy || withdrawing}
                          style={{ minHeight: 44, justifyContent: "center" }}
                          onPress={() =>
                            void run(() => fromCurrentPlan(() => onPlan(line)))
                          }
                        >
                          <Text
                            style={{
                              color: palette.lavender,
                              fontWeight: "600",
                            }}
                          >
                            Takvimde incele ›
                          </Text>
                        </Pressable>
                      )}
                    </View>
                  </View>
                ))}
              </View>
              {discoveryTerm && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    discoveryTerm + " için hizmet ve uzman keşfet"
                  }
                  disabled={busy || withdrawing}
                  onPress={() =>
                    void run(() =>
                      fromCurrentPlan(() => onExplore(discoveryTerm)),
                    )
                  }
                  style={[styles.button, { backgroundColor: palette.raised }]}
                >
                  <Text style={{ color: palette.lavender, fontWeight: "600" }}>
                    Hizmet ve uzman keşfet ›
                  </Text>
                  <Text style={styles.reportMeta}>
                    {discoveryTerm} · Aramadan önce düzenleyebilirsin.
                  </Text>
                </Pressable>
              )}
              <PlanDiscovery
                key={session.id + ":" + session.attempts + ":" + area}
                api={api}
                area={serviceArea}
                goal={intent}
                busy={busy || withdrawing}
                browse={browse}
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={[styles.button, { backgroundColor: palette.raised }]}
                onPress={onCategories}
              >
                <Text style={{ color: palette.lavender, fontWeight: "600" }}>
                  Tüm hizmet kategorilerine göz at ›
                </Text>
                <Text style={styles.reportMeta}>
                  Kendi tercihinle keşfet. Fotoğrafın aramaya eklenmez.
                </Text>
              </Pressable>
              {matchRead === "loading" && (
                <Text>Kayıtlı arama sonucu yükleniyor…</Text>
              )}
              {matchRead === "error" && (
                <Text accessibilityRole="alert">
                  Kayıtlı arama durumu yüklenemedi. Yeni arama başlatmadan
                  durumu yenileyebilirsin.
                </Text>
              )}
              {savedMatching === "RUNNING" && (
                <Text accessibilityLiveRegion="polite">
                  Arama isteği işleniyor. Sonucu kontrol etmek için kayıtlı
                  arama durumunu yenileyebilirsin.
                </Text>
              )}
              {(matchRead === "error" || savedMatching === "RUNNING") &&
                button("Kayıtlı arama durumunu yenile", () =>
                  restoreMatches(session.id, generation.current),
                )}
              {area === "HAIR" && matchingState === "checking" && (
                <Text accessibilityLiveRegion="polite">
                  Eşleştirme durumu kontrol ediliyor…
                </Text>
              )}
              {area === "HAIR" && matchingState === "unavailable" && (
                <Text accessibilityLiveRegion="polite">
                  AI destekli profesyonel arama şu anda kapalı. Yukarıdaki
                  katalog seçimiyle hizmet ve uzman keşfedebilirsin.
                </Text>
              )}
              {area === "HAIR" && matchingState === "error" && (
                <Text accessibilityRole="alert">
                  Eşleştirme durumu kontrol edilemedi. Planın bu ekranda
                  duruyor; yeniden deneyebilirsin.
                </Text>
              )}
              {area === "HAIR" &&
                ["unavailable", "error"].includes(matchingState) &&
                button("Eşleştirme durumunu yenile", async () => {
                  setMatchingRefresh((value) => value + 1);
                })}
              {area === "HAIR" &&
                matchingState === "available" &&
                matchRead === "ready" &&
                savedMatching !== "RUNNING" &&
                !matches &&
                button("Plana göre profesyonel ara", async () => {
                  const epoch = generation.current;
                  const key = `${epoch}:${session.id}:${session.attempts}`;
                  // Lock before the first await: React's busy state may not have rendered yet.
                  if (matches || matchingRequest.current?.key === key) return;
                  const request = { key, completed: false };
                  matchingRequest.current = request;
                  let capabilityChecked = false;
                  try {
                    // Recheck at the explicit action: a flag can close after PLAN loads.
                    const available = await matchingAvailable();
                    if (epoch !== generation.current) return;
                    capabilityChecked = true;
                    if (!available) {
                      setMatchingState("unavailable");
                      return;
                    }
                    setMatchRead("loading");
                    const result = readVisualMatches(
                      await api.request<unknown>(
                        `/mvp/v1/visual/sessions/${session.id}/matches`,
                        "POST",
                        undefined,
                        { timeoutMs: 30000 },
                      ),
                    );
                    if (
                      epoch === generation.current &&
                      matchingRequest.current === request
                    ) {
                      request.completed = true;
                      setMatches(result);
                      setSavedMatching("READY");
                      setMatchRead("ready");
                      if (result.status === "NO_MATCH")
                        await restoreMatches(session.id, epoch);
                    }
                  } catch (error) {
                    if (epoch !== generation.current) return;
                    if (
                      error instanceof ApiError &&
                      [401, 403, 404].includes(error.status)
                    ) {
                      clearMatches();
                      setSession(null);
                      setAnswers([]);
                      throw error;
                    }
                    if (!capabilityChecked) {
                      setMatchingState("error");
                      return;
                    }
                    if (error instanceof ApiError && error.status === 503)
                      setMatchingState("unavailable");
                    // A malformed or lost response cannot authorize a second paid POST.
                    // Reconcile through GET, unless the confirmed request already did so.
                    if (!request.completed)
                      await restoreMatches(session.id, epoch);
                    if (!(error instanceof ApiError && error.status === 409))
                      throw error;
                  } finally {
                    if (
                      matchingRequest.current === request &&
                      !request.completed
                    )
                      matchingRequest.current = null;
                  }
                })}
              {matches && (
                <Text style={styles.heading} accessibilityLiveRegion="polite">
                  {savedMatching === "FAILED"
                    ? "Önceki arama sonucu"
                    : "Arama tamamlandı"}
                </Text>
              )}
              {matches && savedMatching === "FAILED" && (
                <Text accessibilityRole="alert">
                  Yeni arama tamamlanamadı. Önceki sonuç ve planın korundu.
                </Text>
              )}
              {matches?.status === "NO_MATCH" && (
                <Text>
                  {matches.reason === "CONSULTATION_UNCLEAR"
                    ? "Bu danışmanlıkta aranacak hizmet türü net değil. Hedefini netleştirerek yeni danışmanlık başlatabilir veya Keşfet’ten hizmet seçebilirsin."
                    : "Uygun, güncel arama kaydı bulunamadı."}
                </Text>
              )}
              {matches?.status === "NO_MATCH" &&
                matches.reason !== "CONSULTATION_UNCLEAR" &&
                refreshRevision &&
                matchRead === "ready" &&
                savedMatching !== "RUNNING" &&
                matchingState === "available" && (
                  <>
                    <Text>
                      Planını ve fotoğraf analizini koruyarak güncel hizmetlerde
                      yeniden arama yapabilirsin. Bu işlem ücretli AI kullanımı
                      oluşturabilir.
                    </Text>
                    {button("Yeni hizmetlerle tekrar ara", refreshMatches)}
                  </>
                )}
              <VisualExpertOptionsCard
                key={session.id + ":" + session.attempts}
                api={api}
                session={session}
                busy={busy || withdrawing}
                scope={() => {
                  const epoch = generation.current,
                    visibility = reportVisibility.current;
                  return () =>
                    epoch === generation.current &&
                    visibility === reportVisibility.current &&
                    (!AppState.currentState ||
                      AppState.currentState === "active");
                }}
                choose={(catalog, serviceId, staffId) =>
                  choose(catalog, serviceId, staffId)
                }
              />
              {area === "HAIR" &&
                matchRead === "ready" &&
                matches?.items.map((match) => (
                  <View
                    key={`${match.businessId}-${match.serviceId}`}
                    style={styles.reportCard}
                  >
                    <Text style={styles.heading}>
                      {match.businessName} · {match.serviceName}
                    </Text>
                    <Text>
                      Hizmetin uygunluğu ve müsaitliği ayrıca kontrol edilir.
                    </Text>
                    {button(
                      `${match.serviceName} için uzman ve randevu seç`,
                      async () => {
                        const epoch = generation.current,
                          visibility = reportVisibility.current;
                        await withMatchedService(
                          api,
                          session,
                          match,
                          () =>
                            epoch === generation.current &&
                            visibility === reportVisibility.current &&
                            (!AppState.currentState ||
                              AppState.currentState === "active"),
                          denyReport,
                          choose,
                          () => {
                            setMatches(null);
                            setMatchRead("error");
                          },
                        );
                      },
                    )}
                  </View>
                ))}
            </>
          )}

          <Text>
            Öneriler profesyonel değerlendirmesi gerektirir. İşlem veya sonuç
            garantisi verilmez.
          </Text>
        </>
      )}
      {consentId && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fotoğraf iznimi geri çek"
          disabled={withdrawing}
          accessibilityState={{ busy: withdrawing, disabled: withdrawing }}
          style={[
            styles.button,
            {
              backgroundColor: palette.field,
              borderColor: palette.border,
              borderWidth: 1,
            },
          ]}
          onPress={() => {
            if (withdrawalPending.current) return;
            withdrawalPending.current = true;
            const id = consentId;
            setConsultations(
              (current) =>
                current?.filter((item) => item.consentId !== id) ?? null,
            );
            generation.current++;
            setUploadMessage("");
            setReportOpen(false);
            setSession(null);
            clearMatches();
            setAnswers([]);
            setAccepted(false);
            setWithdrawing(true);
            void revoke(id)
              .then(() => {
                setActiveConsents((current) =>
                  current.filter((item) => item.id !== id),
                );
                setConsentId((current) => (current === id ? "" : current));
                setReusableGrant((current) =>
                  current?.id === id ? null : current,
                );
                setMessage(
                  "İzniniz geri çekildi. Erişim kapatıldı. Fotoğrafın fiziksel silinmesi bekleniyor.",
                );
              })
              .catch(() => {
                setMessage(
                  "İznin geri çekildiği doğrulanamadı. İzinlerim listesini kontrol edin.",
                );
              })
              .finally(() => {
                withdrawalPending.current = false;
                setWithdrawing(false);
              });
          }}
        >
          <Text style={{ color: palette.lavender, textAlign: "center" }}>
            Fotoğraf iznimi geri çek
          </Text>
        </Pressable>
      )}
    </View>
  );
}
const useStyles = createThemedStyles((palette) =>
  StyleSheet.create({
    panel: { gap: 12 },
    reportHero: {
      gap: 6,
      marginBottom: 8,
      borderRadius: 20,
      padding: 16,
      backgroundColor: palette.raised,
      borderColor: palette.lavender,
      borderWidth: 1,
    },
    reportHeading: {
      flexDirection: "row",
      alignItems: "center",
      marginBottom: 7,
    },
    statusText: { fontSize: 23, fontWeight: "700", color: palette.lavender },
    reportMeta: { fontSize: 13, lineHeight: 19, color: palette.muted },
    reportCard: {
      gap: 6,
      marginTop: 8,
      borderRadius: 18,
      padding: 14,
      borderWidth: 1,
      borderColor: palette.border,
      backgroundColor: palette.surface,
    },
    reportLine: {
      flexDirection: "row",
      alignItems: "flex-start",
      marginBottom: 6,
    },
    reportText: { flex: 1, color: palette.text, lineHeight: 22 },
    limitationText: { color: palette.text, lineHeight: 21 },
    reportDot: {
      height: 8,
      width: 8,
      marginTop: 7,
      marginRight: 10,
      borderRadius: 4,
      backgroundColor: palette.lavender,
    },
    limitations: {
      gap: 6,
      borderRadius: 12,
      backgroundColor: palette.field,
      padding: 10,
    },
    step: {
      minWidth: 26,
      marginRight: 10,
      height: 26,
      borderRadius: 13,
      backgroundColor: palette.raised,
      justifyContent: "center",
      alignItems: "center",
    },
    stepText: { color: palette.lavender, fontWeight: "700" },
    heading: {
      fontSize: 18,
      fontWeight: "600",
      color: palette.text,
      marginLeft: 6,
    },
    button: {
      backgroundColor: palette.primary,
      borderRadius: 14,
      padding: 12,
      minHeight: 46,
      justifyContent: "center",
    },
    white: { color: "white", fontWeight: "600", textAlign: "center" },
    check: {
      minHeight: 44,
      padding: 12,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 8,
    },
    input: {
      padding: 12,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: 8,
      backgroundColor: palette.field,
      color: palette.text,
    },
  }),
);
