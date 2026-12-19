import type {
  MvpVisualSessionSummary,
  VisualArea,
  VisualPhotoPurpose,
} from "./mvp-visual.js";
import { activeWindow } from "./visual-report-read.js";

type Consent = {
  id: string;
  area: VisualArea;
  expiresAt: string;
  purpose?: VisualPhotoPurpose;
};
const identifier = (id: unknown) =>
  typeof id === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(id);
function time(value: unknown) {
  return typeof value === "string" && activeWindow(value, -Infinity)
    ? Date.parse(value)
    : NaN;
}
function invalid(): never {
  throw new Error("Danışmanlık kayıtları doğrulanamadı.");
}
function scoped<T extends Consent>(
  raw: unknown,
  area: VisualArea,
  limit: number,
  now: number,
) {
  if (!Array.isArray(raw) || raw.length > limit) invalid();
  const seen = new Set<string>();
  return raw.filter((row: T) => {
    if (
      !row ||
      row.area !== area ||
      !identifier(row.id) ||
      seen.has(row.id) ||
      !Number.isFinite(time(row.expiresAt))
    )
      invalid();
    seen.add(row.id);
    return time(row.expiresAt) > now;
  }) as T[];
}
export function activePhotoConsents(
  raw: unknown,
  area: VisualArea,
  now = Date.now(),
) {
  return scoped<Consent>(raw, area, 50, now).map(
    ({ id, expiresAt, purpose }) => {
      if (
        purpose !== undefined &&
        purpose !== "SELF_ANALYSIS" &&
        purpose !== "DESIRED_LOOK"
      )
        invalid();
      return {
        id,
        expiresAt,
        ...(purpose === "DESIRED_LOOK" ? { purpose } : {}),
      };
    },
  );
}
export function activeConsultations(
  raw: unknown,
  area: VisualArea,
  now = Date.now(),
) {
  const items = (raw as { items?: unknown } | null)?.items;
  return scoped<MvpVisualSessionSummary>(items, area, 20, now).map((row) => {
    if (
      !identifier(row.consentId) ||
      !(time(row.createdAt) < time(row.expiresAt)) ||
      !["PLAN", "FAILED", "CREATED", "RUNNING", "NEEDS_INFORMATION"].includes(
        row.status,
      ) ||
      [row.intent, row.target].some(
        (text) =>
          typeof text !== "string" || !text.trim() || text.length > 1000,
      )
    )
      invalid();
    // Only the approved summary crosses into client state; never preserve an
    // unexpected raw image URL, reference asset, or provider response.
    const {
      id,
      area,
      status,
      expiresAt,
      createdAt,
      intent,
      target,
      consentId,
    } = row;
    return {
      id,
      area,
      status,
      expiresAt,
      createdAt,
      intent,
      target,
      consentId,
    };
  });
}
