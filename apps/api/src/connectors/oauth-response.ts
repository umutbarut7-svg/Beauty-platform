// Never buffer an unbounded identity-provider response or forward its error body.
const MAX_RESPONSE_BYTES = 64 * 1024;
export async function tokenResponse(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Invalid grant response");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let result = "";
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("Invalid grant response");
    }
    result += decoder.decode(value, { stream: true });
  }
  const raw: unknown = JSON.parse(result + decoder.decode());
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("Invalid grant response");
  if (response.ok && Object.hasOwn(raw, "error"))
    throw new Error("Contradictory grant response");
  return raw as Record<string, unknown>;
}
