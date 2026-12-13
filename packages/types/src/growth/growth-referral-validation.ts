export const labels = {
  CREATED: "Oluşturuldu",
  CLICKED: "Tıklandı",
  SIGNED_UP: "Kayıt oldu",
  QUALIFIED: "Koşulları karşıladı",
  CONVERTED: "Dönüşüm kaydı",
  REWARDED: "Ödüllendirildi",
  EXPIRED: "Süresi doldu",
  REJECTED: "Reddedildi",
  CANCELLED: "İptal edildi",
  REVERSED: "Geri alındı",
  FRAUD_REVIEW: "İnceleme altında",
} as const;
type State = keyof typeof labels;
export type Summary = {
  since: string;
  until: string;
  total: number;
  states: { state: State; count: number }[];
};
export function parseReferralSummary(input: unknown): Summary | null {
  if (!input || typeof input !== "object") return null;
  const r = input as Record<string, unknown>;
  const count = (v: unknown): v is number =>
    typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
  if (
    r.metric !== "REFERRAL_RECORD_CURRENT_STATE" ||
    typeof r.since !== "string" ||
    typeof r.until !== "string" ||
    Date.parse(r.until) - Date.parse(r.since) !== 30 * 86400000 ||
    !count(r.total) ||
    !Array.isArray(r.states) ||
    r.states.length > Object.keys(labels).length
  )
    return null;
  const seen = new Set<State>(),
    states: Summary["states"] = [];
  let total = 0;
  for (const item of r.states) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof item.state !== "string" ||
      !Object.prototype.hasOwnProperty.call(labels, item.state) ||
      !count(item.count)
    )
      return null;
    const state = item.state as State;
    if (seen.has(state)) return null;
    seen.add(state);
    total += item.count;
    if (!Number.isSafeInteger(total)) return null;
    states.push({ state, count: item.count });
  }
  return total === r.total
    ? { since: r.since, until: r.until, total, states }
    : null;
}
