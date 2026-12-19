export type WorkSample = {
  url: string;
  kind: "Instagram" | "TikTok" | "YouTube" | "Fotoğraf";
};

export function sample(value: unknown): WorkSample | null {
  if (
    typeof value !== "string" ||
    value.length > 300 ||
    !/^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9_@./-]+$/.test(value)
  )
    return null;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^www\./, "");
    if (url.href !== value || value.includes("..")) return null;
    const path = url.pathname;
    if (
      host === "instagram.com" &&
      /^\/(p|reel)\/[a-zA-Z0-9_-]+\/?$/.test(path)
    )
      return { url: value, kind: "Instagram" };
    if (host === "youtube.com" && /^\/shorts\/[a-zA-Z0-9_-]{11}\/?$/.test(path))
      return { url: value, kind: "YouTube" };
    if (
      host === "tiktok.com" &&
      /^\/@[a-zA-Z0-9_.]+\/video\/[0-9]+\/?$/.test(path)
    )
      return { url: value, kind: "TikTok" };
    if (
      /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(host) &&
      !/(^|\.)(local|internal|localhost|test|invalid|home|lan)$/.test(host) &&
      /\.(jpe?g|webp|png)$/i.test(path)
    )
      return { url: value, kind: "Fotoğraf" };
  } catch {
    return null;
  }
  return null;
}
export function samples(value: unknown) {
  if (!Array.isArray(value) || value.length > 6) return [];
  return value.flatMap((v) => {
    const item = sample(v);
    return item ? [item] : [];
  });
}
export function publication(input: string, approved: boolean) {
  const portfolioLinks = [...new Set(input.split(/\s+/).filter(Boolean))];
  if (portfolioLinks.length > 6 || portfolioLinks.some((s) => !sample(s)))
    throw new Error(
      "En fazla 6 doğrudan HTTPS fotoğrafı, Instagram gönderisi, TikTok videosu veya YouTube Shorts bağlantısı girin. Takip parametrelerini kaldırın.",
    );
  if (portfolioLinks.length && !approved)
    throw new Error("Yayın iznini doğrulayın.");
  return {
    portfolioLinks,
    ...(portfolioLinks.length ? { publicationApproved: true } : {}),
  };
}

/** Explicitly separate portrait publication from work samples. Empty means revoke. */
export function portraitPublication(input: string, approved: boolean) {
  const url = input.trim();
  if (!url) return { publicAvatarUrl: null };
  if (!approved || sample(url)?.kind !== "Fotoğraf")
    throw new Error(
      "Doğrudan HTTPS profil fotoğrafı ve ayrı yayın izni gerekli.",
    );
  return { publicAvatarUrl: url, avatarPublicationApproved: true };
}
