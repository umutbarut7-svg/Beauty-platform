import {
  parsePublishedShareService,
  type OrzellShareTarget,
} from "@beauty-platform/types";

export function publicApiBase(apiOrigin: string | undefined, pathPrefix = "") {
  if (!apiOrigin || !["", "/api"].includes(pathPrefix)) return null;
  try {
    const base = new URL(apiOrigin);
    if (
      base.protocol !== "https:" ||
      base.username ||
      base.password ||
      base.search ||
      base.hash ||
      base.pathname !== "/"
    )
      return null;
    return `${base.origin}${pathPrefix}`;
  } catch {
    return null;
  }
}

export async function resolvePublishedService(
  target: OrzellShareTarget,
  apiOrigin: string | undefined,
  transport: typeof fetch = fetch,
  pathPrefix = "",
) {
  if (!apiOrigin || target.resultId) return null;
  try {
    const base = publicApiBase(apiOrigin, pathPrefix);
    if (!base) return null;
    const url = new URL(`${base}/discovery/shared-service`);
    url.searchParams.set("businessId", target.businessId);
    url.searchParams.set("serviceId", target.serviceId);
    if (target.professionalId)
      url.searchParams.set("professionalId", target.professionalId);
    const response = await transport(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      return null;
    }
    // Bound the decoded response even when the reverse proxy streams compressed JSON.
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0,
      raw = "";
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 4 * 1024 * 1024) return null;
        raw += decoder.decode(value, { stream: true });
      }
      return parsePublishedShareService(
        JSON.parse(raw + decoder.decode()),
        target,
      );
    } finally {
      await reader.cancel();
    }
  } catch {
    return null;
  }
}
