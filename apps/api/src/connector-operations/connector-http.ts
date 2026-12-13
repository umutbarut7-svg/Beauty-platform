import { ServiceUnavailableException } from "@nestjs/common";

export async function connectorJson(url: URL, token: string, body?: unknown) {
  return connectorRequestJson(url, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

export const providerNotFound = Symbol("provider not found");

export async function connectorRequestJson(
  url: URL,
  options: RequestInit,
  responseOptions?: { allowNotFound: boolean },
) {
  const unavailable = () =>
    new ServiceUnavailableException("Provider operation unavailable");
  try {
    const response = await fetch(url, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    if (responseOptions?.allowNotFound && response.status === 404) {
      await response.body?.cancel();
      return providerNotFound;
    }
    const reader = response.body?.getReader();
    if (!response.ok || !reader) throw unavailable();
    const decoder = new TextDecoder();
    let text = "";
    let size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) {
        await reader.cancel();
        throw unavailable();
      }
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    throw unavailable();
  }
}
