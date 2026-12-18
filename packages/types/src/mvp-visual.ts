import type { MvpApiClient } from "./mvp-client.js";
import type { VisualFindings } from "./visual-findings.js";
export interface PhotoCapability {
  area?: VisualArea | null;
  available: boolean;
  policy: { version: string; notice: string; retentionHours: number } | null;
  reason: string;
}
// Verify the exact text shown to the user. Do not normalize the notice,
// because the server records the hash of its original bytes.
export function validPhotoPolicy(
  value: unknown,
): value is NonNullable<PhotoCapability["policy"]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const { version, notice, retentionHours } = value as Record<string, unknown>;
  return (
    typeof version === "string" &&
    version.length <= 100 &&
    /[\p{L}\p{N}]/u.test(version) &&
    !/[\p{Cc}\p{Cf}]/u.test(version) &&
    typeof notice === "string" &&
    notice.length <= 10000 &&
    /[\p{L}\p{N}]/u.test(notice) &&
    typeof retentionHours === "number" &&
    Number.isInteger(retentionHours) &&
    retentionHours >= 1 &&
    retentionHours <= 720
  );
}
// A reviewed notice must expressly cover future photos in the same area and
// purpose; old single-use grants are never upgraded automatically.
export type VisualPhotoPurpose = "SELF_ANALYSIS" | "DESIRED_LOOK";
export const DESIRED_LOOK_NOTICE =
  "Hedef görünüm görselini kullanma hakkım ve gerekiyorsa görseldeki kişinin izni var. Bu fotoğraf sadece hedef görünüm danışmanlığı için kullanılabilir.";
export interface DesiredLookPhotoCapability extends PhotoCapability {
  purpose: "DESIRED_LOOK";
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED";
}
export interface DesiredLookDraftReceipt {
  area: VisualArea;
  sessionId: string;
  attempts: number;
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED";
  draft: null | { targetPhotoId: string; consentId: string; expiresAt: string };
}
export interface DesiredLookPhotoPreview {
  area: VisualArea;
  sessionId: string;
  targetPhotoId: string;
  attempts: number;
  expiresAt: string;
  jpeg: string;
  comparisonStatus: "PROVIDER_ACCEPTANCE_REQUIRED";
}
export const REUSABLE_VISUAL_NOTICE =
  "Bu izin, süresi dolana veya geri çekilene kadar aynı alandaki yeni kozmetik AI danışmanlık fotoğraflarım için de geçerlidir.";
export interface ReusableVisualConsent {
  id: string;
  area: VisualArea;
  expiresAt: string;
  policyVersion: string;
  reusable: true;
}
export const VISUAL_AREAS = ["HAIR", "SKIN", "NAIL"] as const;
export type VisualArea = (typeof VISUAL_AREAS)[number];
export interface MvpVisualSession {
  area: VisualArea;
  id: string;
  status: string;
  attempts: number;
  expiresAt: string;
  provider: string | null;
  model: string | null;
  output: null | {
    status: "NEEDS_INFORMATION" | "PLAN";
    observations: string[];
    questions: string[];
    steps: string[];
    searchQuery: string;
    limitations: string[];
    findings?: VisualFindings;
  };
}
export interface MvpVisualSessionSummary {
  area: VisualArea;
  id: string;
  status: string;
  expiresAt: string;
  createdAt: string;
  intent: string;
  target: string;
  consentId: string;
}
export interface VisualComparison {
  area: VisualArea;
  items: Array<{ sessionId: string; attempts: number; storedAt: string }>;
}
// Exact, non-clinical public catalogue labels; no free-form diagnosis or
// medical procedure is admitted to the photo-report expert directory.
export const VISUAL_COSMETIC_SERVICE_TERMS = {
  HAIR: [
    "saç kesimi",
    "saç bakımı",
    "saç boyama",
    "komple boya",
    "dip boya",
    "dip açma boyama",
    "cila",
    "babylight",
    "transparan boya",
    "balyaj",
    "ombre",
    "sombre",
    "facelight",
    "fön",
    "topuz",
    "mikro kaynak",
    "bant kaynak",
    "hayalet kaynak",
    "V-Light kaynak",
  ],
  SKIN: ["cilt bakımı", "yüz bakımı", "nem bakımı"],
  NAIL: ["manikür", "pedikür", "nail art", "kalıcı oje", "tırnak bakımı"],
} as const;
export function visualCosmeticServiceTerm(area: VisualArea, query: string) {
  if (typeof query !== "string") return undefined;
  const normalized = query.trim().normalize("NFC").toLocaleLowerCase("tr-TR");
  return VISUAL_COSMETIC_SERVICE_TERMS[area]?.find(
    (label) => label.toLocaleLowerCase("tr-TR") === normalized,
  );
}
// Additional grooming goals chosen by the customer, never inferred from
// hair/skin findings and never represented as a supported visual measurement.
export const VISUAL_TARGET_COSMETIC_SERVICE_TERMS = {
  HAIR: [
    ...VISUAL_COSMETIC_SERVICE_TERMS.HAIR,
    "sakal kesimi",
    "sakal tasarımı",
    "saç ve sakal tasarımı",
  ],
  SKIN: [
    ...VISUAL_COSMETIC_SERVICE_TERMS.SKIN,
    "kaş tasarımı",
    "kaş şekillendirme",
    "kaş laminasyonu",
    "kirpik tasarımı",
    "kirpik lifting",
    "ipek kirpik",
  ],
  NAIL: VISUAL_COSMETIC_SERVICE_TERMS.NAIL,
} as const;
export function visualTargetCosmeticServiceTerm(
  area: VisualArea,
  query: string,
) {
  if (typeof query !== "string") return undefined;
  const normalized = query.trim().normalize("NFC").toLocaleLowerCase("tr-TR");
  return VISUAL_TARGET_COSMETIC_SERVICE_TERMS[area]?.find(
    (label) => label.toLocaleLowerCase("tr-TR") === normalized,
  );
}
export interface VisualExpertOptions {
  area: VisualArea;
  sessionId: string;
  serviceTerm: string | null;
  status: "OPTIONS" | "NO_MATCH" | "CONSULTATION_UNCLEAR";
  truncated: boolean;
  items: Array<{
    businessId: string;
    businessName: string;
    serviceId: string;
    serviceName: string;
    staffId: string;
    staffName: string;
    completedAppointments: number;
    rating: { average: number; count: number } | null;
    approvedPortfolioCount: number;
    cities: string[];
  }>;
}
// Customer-selected cosmetic service after a verified, still-permitted target
// comparison. The directory does not receive photos or claim AI suitability.
export interface DesiredLookExpertScope {
  targetPhotoId: string;
  attempts: number;
  serviceTerm: string;
}
export interface DesiredLookExpertOptions extends VisualExpertOptions {
  basis: "CUSTOMER_SELECTED_TARGET_SERVICE";
  targetPhotoId: string;
  attempts: number;
}
export interface SemanticMatches {
  provider: "OPENAI_PGVECTOR";
  status: "MATCHED" | "NO_MATCH";
  reason?: "CONSULTATION_UNCLEAR";
  items: Array<{
    businessId: string;
    serviceId: string;
    businessName: string;
    serviceName: string;
    similarity: number;
  }>;
}
export interface VisualMatchingStatus {
  status: "NOT_REQUESTED" | "RUNNING" | "READY" | "FAILED";
  result: SemanticMatches | null;
  refreshRevision?: string;
}
export interface MvpVerificationPolicy {
  automatic: false;
  policy: null | {
    version: string;
    notice: string;
    fields: Array<{ key: string; label: string }>;
  };
}
export interface MvpVerificationRequest {
  id: string;
  policyVersion: string;
  answers: Record<string, string>;
  status: string;
  reviewNote: string | null;
}

export const SEMANTIC_PILOT_TERMS = [
  "saç kesimi",
  "saç boyama",
  "saç bakımı",
  "fön",
  "ombre",
  "balayage",
  "saç kaynak",
  "renklendirme",
] as const;
export type SemanticPilotTerm = (typeof SEMANTIC_PILOT_TERMS)[number];
export interface SemanticPilotCapability {
  configured: boolean;
  terms: SemanticPilotTerm[];
}

export interface SemanticPilotCatalog {
  items: Array<{
    serviceId: string;
    name: string;
    digest: string;
    outboundText: string;
    approved: boolean;
  }>;
  truncated: boolean;
}

type PhotoSide = "BEFORE" | "AFTER";
type PhotoSource = {
  id: string;
  createdAt: string;
  expiresAt: string;
  side: PhotoSide | null;
};
type PassportFrame = PhotoSource & { uri: string };
type PhotoState = {
  busy: boolean;
  open: boolean;
  frames: PassportFrame[];
  choices: PhotoSource[];
  message?: string;
};
const emptyPhotos = (): PhotoState => ({
  busy: false,
  open: false,
  frames: [],
  choices: [],
});
const validPhotoId = (s: string) =>
  typeof s === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(s);
export const photoSlotLabels = { BEFORE: "Öncesi", AFTER: "Sonrası" };
export const passportPhotoNotice =
  "Yalnız kendi fotoğrafını seç. Bağlantı sadece sana görünür, mevcut izin süresini uzatmaz ve yeni analiz başlatmaz.";
// A visible card owns the only copy in the UI. Close on background, expiry or disposal.
export function passportGallery(
  api: Pick<MvpApiClient, "request">,
  resultId: string,
  render: (value: PhotoState) => void,
) {
  if (!validPhotoId(resultId)) throw new Error("Invalid passport result");
  const url = "/mvp/v1/passport/" + resultId + "/photos";
  let generation = 0;
  let state = emptyPhotos();
  let timer: ReturnType<typeof setTimeout> | undefined;
  function publish(next: PhotoState) {
    state = next;
    render(next);
  }
  function dispose() {
    generation++;
    clearTimeout(timer);
    state = emptyPhotos();
  }
  function close() {
    dispose();
    render(state);
  }
  async function load(action?: { photo: PhotoSource; side: PhotoSide | null }) {
    if (state.busy) return;
    if (
      action &&
      !state.frames.some(
        (f) => f.id === action.photo.id && Date.parse(f.expiresAt) > Date.now(),
      )
    )
      return;
    dispose();
    const rev = generation;
    publish({ ...emptyPhotos(), busy: true, open: true });
    try {
      if (action) {
        const { photo, side } = action;
        await api.request(
          url + "/" + photo.id + (side ? "/link" : "/unlink"),
          "POST",
          side ? { side, accepted: true } : undefined,
        );
        if (rev !== generation) return;
      }
      const page = await api.request<{
        available: boolean;
        items: PhotoSource[];
      }>(url);
      if (rev !== generation) return;
      if (page.available !== true) {
        publish({
          ...emptyPhotos(),
          open: true,
          message: "Özel fotoğraflar şu anda kullanılamıyor.",
        });
        return;
      }
      if (
        !Array.isArray(page.items) ||
        page.items.length > 52 ||
        new Set(page.items.map((x) => x.id)).size !== page.items.length ||
        page.items.some(
          (x) =>
            !validPhotoId(x.id) ||
            !Number.isFinite(Date.parse(x.createdAt)) ||
            !(Date.parse(x.expiresAt) > Date.now()) ||
            !(x.side === null || x.side === "BEFORE" || x.side === "AFTER"),
        )
      )
        throw new Error();
      const linked = page.items.filter((x) => x.side);
      if (new Set(linked.map((x) => x.side)).size !== linked.length)
        throw new Error();
      const frames = await Promise.all(linked.map(preview));
      if (rev !== generation) return;
      display({
        busy: false,
        open: true,
        frames: frames.sort(
          (a, b) => Number(b.side === "BEFORE") - Number(a.side === "BEFORE"),
        ),
        choices: page.items.filter((x) => !x.side),
        message: page.items.length
          ? undefined
          : "Henüz geçerli izinle yüklenmiş fotoğrafın yok.",
      });
    } catch {
      if (rev === generation) fail();
    }
  }
  function fail() {
    dispose();
    publish({
      ...emptyPhotos(),
      open: true,
      message:
        "Fotoğraflar doğrulanamadı. Yeniden yükleyip güncel kaydı kontrol et.",
    });
  }
  async function preview(photo: PhotoSource) {
    const r = await api.request<{
      photoId: string;
      expiresAt: string;
      jpeg: string;
    }>(url + "/" + photo.id);
    if (
      r.photoId !== photo.id ||
      r.expiresAt !== photo.expiresAt ||
      typeof r.jpeg !== "string" ||
      r.jpeg.length > 8000000 ||
      !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(r.jpeg)
    )
      throw new Error();
    return { ...photo, uri: "data:image/jpeg;base64," + r.jpeg };
  }
  function display(next: PhotoState) {
    clearTimeout(timer);
    const ttl = Math.min(
      60000,
      ...next.frames.map((f) => Date.parse(f.expiresAt) - Date.now()),
    );
    if (ttl <= 0) return close();
    timer = setTimeout(close, ttl);
    publish(next);
  }
  async function choose(id: string) {
    const photo = state.choices.find((x) => x.id === id);
    if (!photo || state.busy || !(Date.parse(photo.expiresAt) > Date.now()))
      return;
    const rev = generation;
    publish({ ...state, busy: true });
    try {
      const frame = await preview(photo);
      if (rev === generation)
        display({
          ...state,
          busy: false,
          frames: [...state.frames.filter((x) => x.side), frame],
        });
    } catch {
      if (rev === generation) fail();
    }
  }
  return { load, choose, dispose, close };
}
export type PassportGalleryState = Parameters<
  Parameters<typeof passportGallery>[2]
>[0];
