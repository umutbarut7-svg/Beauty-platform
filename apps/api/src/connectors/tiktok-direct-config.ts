import { ServiceUnavailableException } from "@nestjs/common";

function unavailable() {
  return new ServiceUnavailableException("TikTok Direct Post unavailable");
}

function record(raw: unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw unavailable();
  return raw as Record<string, unknown>;
}

export function tiktokDirectAsset(businessId: string) {
  const {
    ORZELL_TIKTOK_DIRECT_AUDITED_APP_ENABLED: enabled,
    ORZELL_TIKTOK_DIRECT_APPROVED_PREFIX: prefixValue,
    ORZELL_TIKTOK_DIRECT_MEDIA: config,
    ORZELL_PUBLIC_ORIGIN: origin,
  } = process.env;
  if (
    enabled !== "true" ||
    !prefixValue ||
    !config ||
    !origin ||
    config.length > 500_000
  )
    throw unavailable();
  try {
    const entries = record(JSON.parse(config));
    if (!Object.hasOwn(entries, businessId)) throw unavailable();
    const { videoUrl, durationSeconds, openId } = record(entries[businessId]);
    if (
      typeof videoUrl !== "string" ||
      videoUrl.length > 2048 ||
      typeof durationSeconds !== "number" ||
      !Number.isSafeInteger(durationSeconds) ||
      durationSeconds < 1 ||
      durationSeconds > 3600 ||
      typeof openId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(openId)
    )
      throw unavailable();
    const prefix = new URL(prefixValue);
    const video = new URL(videoUrl);
    const publicOrigin = new URL(origin);
    if (
      publicOrigin.protocol !== "https:" ||
      (origin !== publicOrigin.origin &&
        origin !== publicOrigin.origin + "/") ||
      prefix.href !== prefixValue ||
      prefix.origin !== publicOrigin.origin ||
      prefix.username ||
      prefix.password ||
      prefix.search ||
      prefix.hash ||
      !prefix.pathname.endsWith("/") ||
      prefix.pathname === "/" ||
      video.href !== videoUrl ||
      video.origin !== prefix.origin ||
      video.username ||
      video.password ||
      video.search ||
      video.hash ||
      !video.pathname.startsWith(prefix.pathname) ||
      !/\.mp4$/i.test(video.pathname) ||
      /%(?:2f|5c|25)/i.test(prefix.pathname + video.pathname)
    )
      throw unavailable();
    return { videoUrl, durationSeconds, openId };
  } catch {
    throw unavailable();
  }
}

export function tiktokDirectAllowed(businessId: string): boolean {
  try {
    tiktokDirectAsset(businessId);
    return true;
  } catch {
    return false;
  }
}
