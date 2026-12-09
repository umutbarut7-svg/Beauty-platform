export type SocialChannel =
  | "INSTAGRAM"
  | "FACEBOOK"
  | "TIKTOK"
  | "WHATSAPP"
  | "GOOGLE"
  | "YOUTUBE"
  | "OTHER";
const aliases: Readonly<Record<string, SocialChannel>> = Object.freeze({
  instagram: "INSTAGRAM",
  ig: "INSTAGRAM",
  facebook: "FACEBOOK",
  fb: "FACEBOOK",
  tiktok: "TIKTOK",
  whatsapp: "WHATSAPP",
  google: "GOOGLE",
  youtube: "YOUTUBE",
});
export function socialChannel(source: unknown): SocialChannel {
  if (typeof source !== "string" || source.length > 64) return "OTHER";
  const key = source.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(aliases, key)
    ? (aliases[key] ?? "OTHER")
    : "OTHER";
}
export function socialTouchSummary(
  input: unknown,
): { channel: SocialChannel; touches: number }[] | null {
  if (!Array.isArray(input) || input.length > 50) return null;
  const counts = new Map<SocialChannel, number>();
  const seen = new Set<string>();
  for (const entry of input) {
    if (!entry || typeof entry !== "object") return null;
    const row = entry as Record<string, unknown>;
    if (
      typeof row.source !== "string" ||
      seen.has(row.source) ||
      typeof row.touches !== "number" ||
      !Number.isSafeInteger(row.touches) ||
      row.touches < 0
    )
      return null;
    seen.add(row.source);
    const channel = socialChannel(row.source);
    const total = (counts.get(channel) ?? 0) + row.touches;
    if (!Number.isSafeInteger(total)) return null;
    counts.set(channel, total);
  }
  return Array.from(counts, ([channel, touches]) => ({
    channel,
    touches,
  })).sort(
    (a, b) => b.touches - a.touches || a.channel.localeCompare(b.channel),
  );
}
// Recorded source labels are not verified platform referrals.
// Do not sum distinct subject counts across aliases; identities can overlap.
// Preserve the strict existing Smart Link URL contract.
