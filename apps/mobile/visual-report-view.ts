import type {
  MvpVisualSession,
  PhotoCapability,
  VisualArea,
  MvpApiClient,
} from "@beauty-platform/types";

// A readiness response is useful only for the explicitly requested area.
export function areaCapability(raw: unknown, expected: VisualArea) {
  const row = raw as PhotoCapability | null;
  const policy = row?.policy;
  if (
    row?.area === expected &&
    row.available === true &&
    policy &&
    typeof policy.version === "string" &&
    policy.version.trim() &&
    typeof policy.notice === "string" &&
    policy.notice.trim() &&
    Number.isFinite(policy.retentionHours) &&
    policy.retentionHours > 0
  )
    return row;
  return {
    area: expected,
    available: false,
    policy: null,
    reason: "AREA_READINESS_REQUIRED",
  };
}

const visualAreas = ["HAIR", "SKIN", "NAIL"] as const;
export type AreaReadiness = Record<VisualArea, PhotoCapability>;
export function closedAreaReadiness(): AreaReadiness {
  return {
    HAIR: areaCapability(null, "HAIR"),
    SKIN: areaCapability(null, "SKIN"),
    NAIL: areaCapability(null, "NAIL"),
  };
}
export async function readAreaReadiness(
  api: Pick<MvpApiClient, "request">,
): Promise<AreaReadiness> {
  const raw: unknown = await api.request("/mvp/v1/photos/policies");
  const items = (raw as { items?: unknown } | null)?.items;
  if (!Array.isArray(items) || items.length !== 3)
    throw new Error("Analiz alanlarının durumu doğrulanamadı.");
  const result = closedAreaReadiness();
  for (const area of visualAreas) {
    const rows = items.filter(
      (row: unknown) => (row as PhotoCapability | null)?.area === area,
    );
    if (rows.length !== 1)
      throw new Error("Analiz alanlarının durumu doğrulanamadı.");
    result[area] = areaCapability(rows[0], area);
  }
  return result;
}

// The server owns consent and attribution. Reject incomplete or stale responses
// before attempting to render their text, actions or linked photographs.
export function visibleVisualReport(
  session: MvpVisualSession | null,
  now = Date.now(),
  expectedArea: VisualArea = "HAIR",
) {
  if (
    !["HAIR", "SKIN", "NAIL"].includes(expectedArea) ||
    !session ||
    session.area !== expectedArea ||
    !session.output ||
    session.provider !== "OPENAI" ||
    typeof session.model !== "string" ||
    !session.model.trim() ||
    !Number.isSafeInteger(session.attempts) ||
    session.attempts < 1 ||
    !(Date.parse(session.expiresAt) > now)
  )
    return null;
  const out = session.output;
  if (
    (session.status !== "PLAN" && session.status !== "NEEDS_INFORMATION") ||
    out.status !== session.status ||
    typeof out.searchQuery !== "string" ||
    out.searchQuery.length > 200
  )
    return null;
  for (const key of [
    "observations",
    "questions",
    "steps",
    "limitations",
  ] as const) {
    const lines = out[key];
    if (
      !Array.isArray(lines) ||
      lines.length > (key === "questions" ? 3 : 8) ||
      lines.some(
        (line) => typeof line !== "string" || !line.trim() || line.length > 500,
      )
    )
      return null;
  }
  if (
    out.status === "PLAN"
      ? !out.steps.length || out.questions.length || !out.searchQuery.trim()
      : !out.questions.length ||
        out.steps.length > 0 ||
        !!out.searchQuery.trim()
  )
    return null;
  return out;
}

export type ReportPreview = {
  area: VisualArea;
  sessionId: string;
  attempts: number;
  expiresAt: string;
  jpeg: string;
};
export function reportPreviewUri(
  session: MvpVisualSession,
  preview: ReportPreview,
  now = Date.now(),
) {
  if (
    !visibleVisualReport(session, now, session.area) ||
    preview?.area !== session.area ||
    preview?.sessionId !== session.id ||
    preview.attempts !== session.attempts ||
    !(Date.parse(preview.expiresAt) > now) ||
    Date.parse(preview.expiresAt) > Date.parse(session.expiresAt) ||
    typeof preview.jpeg !== "string" ||
    preview.jpeg.length > 8000000 ||
    preview.jpeg.length % 4 !== 0 ||
    !/^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(preview.jpeg)
  )
    return null;
  return "data:image/jpeg;base64," + preview.jpeg;
}
