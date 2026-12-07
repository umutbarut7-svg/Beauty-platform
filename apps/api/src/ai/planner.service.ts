import { Injectable } from "@nestjs/common";
import type { AgentIntent, AgentPlan, AgentType } from "./agent.types.js";
import type { AgentMessageDto } from "./agent.dto.js";
const TOOL_BY_INTENT: Partial<Record<AgentIntent, string>> = {
  DISCOVER_BUSINESS: "discovery.search",
  DISCOVER_SERVICE: "discovery.search",
  DISCOVER_PROFESSIONAL: "discovery.search",
  CHECK_AVAILABILITY: "availability.check",
  CREATE_BOOKING: "booking.create",
  MODIFY_BOOKING: "booking.modify",
  CANCEL_BOOKING: "booking.cancel",
  VIEW_BOOKING: "booking.get",
};
@Injectable()
export class AgentPlanner {
  plan(message: AgentMessageDto, agentType?: AgentType): AgentPlan {
    const text = message.content
      .normalize("NFC")
      .trim()
      .toLocaleLowerCase("tr-TR");
    const businessTool =
      agentType === "BUSINESS_GROWTH" &&
      (!message.intent || message.intent === "BUSINESS_INSIGHT")
        ? this.businessTool(text)
        : undefined;
    const intent =
      message.intent ??
      (agentType === "BUSINESS_GROWTH"
        ? businessTool ? "BUSINESS_INSIGHT" : "UNKNOWN"
        : this.detect(text));
    const toolName =
      message.requestedTool ??
      (intent === "BUSINESS_INSIGHT" && agentType === "BUSINESS_GROWTH"
        ? businessTool
        : TOOL_BY_INTENT[intent]);
    const args = { ...(message.arguments ?? {}) };
    const missing = this.required(toolName).filter(
      (key) => args[key] === undefined,
    );
    const field = missing[0];
    return {
      intent,
      goal: intent === "UNKNOWN" ? null : intent,
      toolName,
      arguments: args,
      missingInformation: missing,
      question: field
        ? {
            field,
            reason: "Tool execution requires this value",
            priority: 100,
            questionKey: `agent.question.${field}`,
          }
        : undefined,
    };
  }
  private businessTool(text: string): string | undefined {
    const matches = [
      [/boş randevu|boş saat|kapasite|empty slots|capacity/u, "marketplace.capacity"],
      [/müşteri talebi|hizmet talebi|talep görüyor|customer demand|service demand/u, "marketplace.demand"],
      [/müşteri kazan|daha fazla müşteri|new customers|customer acquisition/u, "business_intelligence.opportunities"],
      [/gelir.*artır|increase revenue|grow revenue/u, "business_intelligence.recommendations"],
      [/performans|performance|işletme analizi|business insights/u, "business_intelligence.insights"],
    ] as const;
    const found = matches.filter(([pattern]) => pattern.test(text));
    return found.length === 1 ? found[0]?.[1] : undefined;
  }
  private detect(text: string): AgentIntent {
    if (/iptal|cancel/.test(text)) return "CANCEL_BOOKING";
    if (/değiştir|reschedule|modify/.test(text)) return "MODIFY_BOOKING";
    if (/randevu|ayırt|book/.test(text)) return "CREATE_BOOKING";
    if (/müsait|availability/.test(text)) return "CHECK_AVAILABILITY";
    if (/salon|işletme|hizmet|professional|uzman|ara|bul/.test(text))
      return "DISCOVER_SERVICE";
    return "UNKNOWN";
  }
  private required(tool?: string) {
    return tool === "availability.check"
      ? ["serviceId", "locationId", "date"]
      : tool === "booking.create"
        ? ["locationId", "serviceId", "staffMemberId", "startsAt"]
        : tool === "booking.modify"
          ? ["appointmentId"]
          : tool === "booking.cancel" || tool === "booking.get"
            ? ["appointmentId"]
            : [];
  }
}
