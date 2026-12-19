import { Injectable } from "@nestjs/common";
import { assistantServiceMatchInput } from "@beauty-platform/types";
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
    if (
      (agentType === "CUSTOMER_BEAUTY" || agentType === "BOOKING") &&
      !message.requestedTool &&
      !message.arguments &&
      (!message.intent || message.intent === "DISCOVER_SERVICE")
    ) {
      let input: ReturnType<typeof assistantServiceMatchInput>;
      try {
        input = assistantServiceMatchInput(message.content);
      } catch {
        return {
          intent: "DISCOVER_SERVICE",
          goal: "DISCOVER_SERVICE",
          toolName: "discovery.search",
          arguments: {},
          missingInformation: ["service"],
          question: {
            field: "service",
            reason: "Service search needs a valid service name",
            priority: 100,
            questionKey: "agent.question.service",
          },
        };
      }
      if (input)
        return {
          intent: "DISCOVER_SERVICE",
          goal: "DISCOVER_SERVICE",
          toolName: "discovery.search",
          arguments: {
            service: input.service,
            entityType: "SERVICE",
            limit: 20,
          },
          missingInformation: [],
        };
    }
    const businessTool =
      agentType === "BUSINESS_GROWTH" &&
      (!message.intent || message.intent === "BUSINESS_INSIGHT")
        ? this.businessTool(text)
        : undefined;
    const domainTool =
      !message.intent ||
      message.intent === "BEAUTY_ADVICE" ||
      message.intent === "PROFESSIONAL_ASSISTANCE"
        ? this.domainTool(text, agentType)
        : undefined;
    const intent =
      message.intent ??
      (agentType === "BUSINESS_GROWTH"
        ? businessTool
          ? "BUSINESS_INSIGHT"
          : "UNKNOWN"
        : domainTool
          ? agentType === "CUSTOMER_BEAUTY"
            ? "BEAUTY_ADVICE"
            : "PROFESSIONAL_ASSISTANCE"
          : this.detect(text));
    const toolName =
      message.requestedTool ??
      (intent === "BUSINESS_INSIGHT" && agentType === "BUSINESS_GROWTH"
        ? businessTool
        : (intent === "BEAUTY_ADVICE" && agentType === "CUSTOMER_BEAUTY") ||
            (intent === "PROFESSIONAL_ASSISTANCE" &&
              agentType === "PROFESSIONAL_COPILOT")
          ? domainTool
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
      [
        /^müşteri edinim özeti$|^customer acquisition summary$/u,
        "growth.completed_booking_summary",
      ],
      [
        /^gün sonu kasa kontrolü$|^daily cash closing status$/u,
        "financial.daily_close_status",
      ],
      [/^düşük stoktaki ürünler$|^low stock products$/u, "inventory.low_stock"],
      [
        /^gelir ve gider tahmini$|^revenue and expense forecast$/u,
        "financial.forecast_summary",
      ],
      [
        /boş randevu|boş saat|kapasite|empty slots|capacity/u,
        "marketplace.capacity",
      ],
      [
        /müşteri talebi|hizmet talebi|talep görüyor|customer demand|service demand/u,
        "marketplace.demand",
      ],
      [
        /müşteri kazan|daha fazla müşteri|new customers|customer acquisition/u,
        "business_intelligence.opportunities",
      ],
      [
        /gelir.*artır|increase revenue|grow revenue/u,
        "business_intelligence.recommendations",
      ],
      [
        /performans|performance|işletme analizi|business insights/u,
        "business_intelligence.insights",
      ],
    ] as const;
    const found = matches.filter(([pattern]) => pattern.test(text));
    return found.length === 1 ? found[0]?.[1] : undefined;
  }
  private domainTool(text: string, agentType?: AgentType): string | undefined {
    // Exact read-only requests only; do not interpret arbitrary text as a write.
    const customer: Record<string, string> = {
      "bakım tercihlerim": "beauty_dna.context",
      "sonraki hizmet önerim": "prediction.next_service",
      "bakım zamanı önerim": "prediction.maintenance_window",
      "hizmet geçmişim": "customer.service_history",
    };
    const professional: Record<string, string> = {
      "mesleki becerilerim": "professional_intelligence.context",
      "mesleki gelişim geçmişim": "professional_intelligence.timeline",
    };
    const map =
      agentType === "CUSTOMER_BEAUTY"
        ? customer
        : agentType === "PROFESSIONAL_COPILOT"
          ? professional
          : undefined;
    return map && Object.prototype.hasOwnProperty.call(map, text)
      ? map[text]
      : undefined;
  }
  private detect(text: string): AgentIntent {
    if (/iptal|cancel/.test(text)) return "CANCEL_BOOKING";
    if (/değiştir|reschedule|modify/.test(text)) return "MODIFY_BOOKING";
    if (
      /müsait|availability|boş randevu|boş saat|available appointment/.test(
        text,
      )
    )
      return "CHECK_AVAILABILITY";
    if (/randevu|ayırt|book/.test(text)) return "CREATE_BOOKING";
    if (/salon|işletme|hizmet|professional|uzman|ara|bul/.test(text))
      return "DISCOVER_SERVICE";
    return "UNKNOWN";
  }
  private required(tool?: string) {
    if (
      tool &&
      [
        "beauty_dna.context",
        "prediction.list",
        "prediction.next_service",
        "prediction.maintenance_window",
        "prediction.rebooking",
        "customer.service_history",
      ].includes(tool)
    )
      return ["customerId"];
    if (
      tool &&
      [
        "professional_intelligence.context",
        "professional_intelligence.timeline",
      ].includes(tool)
    )
      return ["professionalId"];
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
