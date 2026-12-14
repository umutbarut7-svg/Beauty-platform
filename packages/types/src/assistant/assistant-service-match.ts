import { parseServiceMatches, serviceMatchRequest } from "../service-match.js";
import type { MvpApiClient } from "../mvp-client.js";
import {
  createAssistantClient,
  type AssistantResponse,
} from "./assistant-client.js";
import { assistantCanAsk } from "./assistant-prompts.js";

export function assistantServiceMatchInput(message: string) {
  const prefix = "hizmet bul:";
  const text = message.normalize("NFC").trim();
  if (!text.toLocaleLowerCase("tr-TR").startsWith(prefix)) return null;
  const request = serviceMatchRequest({
    service: text.slice(prefix.length),
    city: "",
    verifiedOnly: false,
  });
  return { service: request.service, city: "", verifiedOnly: false };
}

export function assistantServiceMatches(result: unknown, message: string) {
  try {
    const input = assistantServiceMatchInput(message);
    return input ? parseServiceMatches(result, input) : null;
  } catch {
    return null;
  }
}

export async function askAssistantServiceMatch(
  api: MvpApiClient,
  businessId: string,
  message: string,
  session: AssistantResponse | null,
) {
  if (!assistantServiceMatchInput(message) || !assistantCanAsk(session))
    throw new Error("Assistant search unavailable");
  const client = createAssistantClient(api, businessId);
  const current = session ?? (await client.start("CUSTOMER_BEAUTY"));
  if (!assistantCanAsk(current)) return current;
  return client.ask(current.sessionId, message);
}
