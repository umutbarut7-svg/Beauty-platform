const sources = new Set([
  "REFERRAL",
  "ORGANIC",
  "SEARCH",
  "SOCIAL",
  "PAID",
  "INFLUENCER",
  "PARTNER",
  "CAMPAIGN",
  "DIRECT",
  "UNKNOWN",
]);
const models = new Set(["FIRST_TOUCH", "LAST_TOUCH"]);
const campaignKeys = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
]);

export interface AttributionTouchInput {
  touchId: string;
  anonymousId?: string;
  subjectId?: string;
  source: string;
  model: string;
  utm?: Record<string, string>;
}

// These are labels supplied by an authorized caller, not proof of conversion
// or permission to collect tracking data. Use opaque campaign identifiers;
// never send full URLs, contact details or free-form search queries.
export function normalizeAttributionTouch(input: AttributionTouchInput) {
  const validId = (value: unknown) =>
    typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
  if (
    !validId(input.touchId) ||
    (input.anonymousId !== undefined && !validId(input.anonymousId)) ||
    (input.subjectId !== undefined && !validId(input.subjectId)) ||
    (!input.anonymousId && !input.subjectId) ||
    !sources.has(input.source) ||
    !models.has(input.model)
  )
    throw new RangeError("Invalid attribution touch");

  const utm: Record<string, string> = {};
  if (input.utm !== undefined) {
    if (!input.utm || typeof input.utm !== "object" || Array.isArray(input.utm))
      throw new RangeError("Invalid campaign metadata");
    for (const [key, value] of Object.entries(input.utm)) {
      if (
        !campaignKeys.has(key) ||
        typeof value !== "string" ||
        !/^[A-Za-z0-9_-]{1,100}$/.test(value)
      )
        throw new RangeError("Invalid campaign metadata");
      utm[key] = value;
    }
  }
  return {
    touchId: input.touchId,
    anonymousId: input.anonymousId ?? null,
    subjectId: input.subjectId ?? null,
    source: input.source,
    model: input.model,
    utm,
  };
}

export function sameCampaignMetadata(
  stored: unknown,
  incoming: Record<string, string>,
) {
  if (stored === null || stored === undefined)
    return Object.keys(incoming).length === 0;
  if (typeof stored !== "object" || Array.isArray(stored)) return false;
  const entries = Object.entries(stored);
  return (
    entries.length === Object.keys(incoming).length &&
    entries.every(([key, value]) => incoming[key] === value)
  );
}
