import type { PrismaService } from "../database/prisma.service.js";
import type { AgentIdentity, AgentPlan, AgentType } from "./agent.types.js";
import type { AgentMessageDto } from "./agent.dto.js";
const customerTools = new Set([
  "beauty_dna.context",
  "customer.service_history",
  "prediction.next_service",
  "prediction.maintenance_window",
]);
const professionalTools = new Set([
  "professional_intelligence.context",
  "professional_intelligence.timeline",
]);
// Only the existing natural-language self-read route is eligible. Explicit caller
// supplied identifiers remain subject to the existing registry authorization.
export async function bindAssistantSelfContext(
  db: PrismaService,
  identity: AgentIdentity,
  kind: AgentType,
  message: AgentMessageDto,
  plan: AgentPlan,
): Promise<AgentPlan> {
  if (
    message.source !== "TEXT" ||
    message.requestedTool !== undefined ||
    message.arguments !== undefined ||
    !plan.toolName ||
    Object.keys(plan.arguments).length !== 0
  )
    return plan;
  const customer =
    kind === "CUSTOMER_BEAUTY" && customerTools.has(plan.toolName);
  const professional =
    kind === "PROFESSIONAL_COPILOT" && professionalTools.has(plan.toolName);
  if (!customer && !professional) return plan;
  const key = customer ? "customerId" : "professionalId";
  if (
    plan.missingInformation.length !== 1 ||
    plan.missingInformation[0] !== key
  )
    return plan;
  const rows: Array<{ id: string }> = customer
    ? await db.businessCustomer.findMany({
        where: {
          businessId: identity.businessId,
          archivedAt: null,
          mergedIntoId: null,
          userCustomer: { userId: identity.user.id },
        },
        select: { id: true },
        take: 2,
      })
    : await db.staff.findMany({
        where: {
          businessId: identity.businessId,
          userId: identity.user.id,
          isActive: true,
        },
        select: { id: true },
        take: 2,
      });
  if (
    rows.length !== 1 ||
    !rows[0] ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(rows[0].id)
  )
    return plan;
  const { question, ...rest } = plan;
  void question;
  return { ...rest, arguments: { [key]: rows[0].id }, missingInformation: [] };
}
