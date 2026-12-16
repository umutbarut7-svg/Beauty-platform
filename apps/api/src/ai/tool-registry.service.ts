/* eslint-disable @typescript-eslint/consistent-type-imports */
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import { validate } from "class-validator";
import { GrowthService } from "../growth/growth.service.js";
import { InventoryService } from "../inventory/inventory.service.js";
import { MonetizationService } from "../monetization/monetization.service.js";
import { DiscoveryService } from "../discovery/discovery.service.js";
import { AvailabilityService } from "../appointments/availability.service.js";
import { AppointmentsService } from "../appointments/appointments.service.js";
import { PRISMA_SERVICE } from "../database/database.tokens.js";
import type { PrismaService } from "../database/prisma.service.js";
import { customerAssistantHistoryScope } from "./customer-assistant-history-scope.js";
import { professionalBookingScope } from "./professional-booking-scope.js";
import type { AgentTool } from "./agent.types.js";
import { DiscoverySearchQueryDto } from "../discovery/discovery.dto.js";
import { BeautyDNAService } from "../beauty-dna/beauty-dna.service.js";
import { ProfessionalIntelligenceService } from "../professional-intelligence/professional-intelligence.service.js";
import { BusinessIntelligenceService } from "../business-intelligence/business-intelligence.service.js";
import { PredictionsService } from "../predictions/predictions.service.js";
import { MarketplaceLiquidityService } from "../marketplace-liquidity/marketplace-liquidity.service.js";
@Injectable()
export class ToolRegistry {
  private readonly tools = new Map<string, AgentTool>();
  constructor(
    discovery: DiscoveryService,
    availability: AvailabilityService,
    appointments: AppointmentsService,
    predictions: PredictionsService,
    beautyDNA: BeautyDNAService,
    professionalIntelligence: ProfessionalIntelligenceService,
    businessIntelligence: BusinessIntelligenceService,
    marketplaceLiquidity: MarketplaceLiquidityService,
    @Inject(PRISMA_SERVICE) db: PrismaService,
    inventory: InventoryService,
    monetization: MonetizationService,
    growth: GrowthService,
  ) {
    const ownCustomerId = async (
      value: unknown,
      c: Parameters<AgentTool["execute"]>[1],
    ) => {
      if (typeof value !== "string" || !value.trim())
        throw new BadRequestException("Customer context unavailable");
      const subject = await db.businessCustomer.findFirst({
        where: {
          id: value,
          businessId: c.businessId,
          archivedAt: null,
          mergedIntoId: null,
          userCustomer: { userId: c.user.id },
        },
        select: { id: true },
      });
      if (!subject)
        throw new BadRequestException("Customer context unavailable");
      return subject.id;
    };
    const readOwnCustomer = async (
      value: unknown,
      c: Parameters<AgentTool["execute"]>[1],
      read: (customerId: string) => Promise<unknown>,
    ) => {
      const customerId = await ownCustomerId(value, c);
      const result = await read(customerId);
      await ownCustomerId(customerId, c);
      return result;
    };
    const definitions: AgentTool[] = [
      this.tool(
        "discovery.search",
        "READ",
        false,
        [
          "query",
          "service",
          "entityType",
          "categoryId",
          "serviceId",
          "professionalId",
          "businessId",
          "locationId",
          "city",
          "verifiedOnly",
          "district",
          "latitude",
          "longitude",
          "radiusKm",
          "minPrice",
          "maxPrice",
          "availableFrom",
          "availableTo",
          "sort",
          "limit",
        ],
        async (i) => {
          const query = Object.assign(new DiscoverySearchQueryDto(), i);
          if (
            (
              await validate(query, {
                whitelist: true,
                forbidNonWhitelisted: true,
                forbidUnknownValues: true,
              })
            ).length
          )
            throw new BadRequestException("Invalid discovery tool arguments");
          return discovery.search(query);
        },
      ),
      this.tool(
        "availability.check",
        "READ",
        false,
        ["serviceId", "locationId", "staffMemberId", "date"],
        (i, c) =>
          availability.calculate({
            businessId: c.businessId,
            serviceId: String(i.serviceId),
            locationId: String(i.locationId),
            staffMemberId: i.staffMemberId
              ? String(i.staffMemberId)
              : undefined,
            date: String(i.date),
          }),
      ),
      this.tool("business.get", "READ", false, ["businessId"], async (i, c) => {
        if (i.businessId !== undefined && String(i.businessId) !== c.businessId)
          throw new BadRequestException("Cross-tenant business access denied");
        return db.business.findFirst({
          where: { id: c.businessId, status: "ACTIVE" },
          select: {
            id: true,
            name: true,
            slug: true,
            city: true,
            district: true,
            isVerified: true,
          },
        });
      }),
      this.tool(
        "booking.get",
        "READ",
        false,
        ["appointmentId"],
        async (i, c) => {
          const session = await db.agentSession.findFirst({
            where: {
              id: c.sessionId,
              businessId: c.businessId,
              userId: c.user.id,
            },
            select: { agentType: true },
          });
          if (!session)
            throw new BadRequestException("Agent session unavailable");
          if (session.agentType !== "PROFESSIONAL_COPILOT")
            return this.safeAppointment(
              await appointments.get(
                c.user,
                c.businessId,
                String(i.appointmentId),
              ),
            );

          if (typeof i.appointmentId !== "string" || !i.appointmentId.trim())
            throw new BadRequestException("Appointment unavailable");
          const ownAssignment = async () => {
            const [staff, member] = await Promise.all([
              db.staff.findFirst({
                where: {
                  businessId: c.businessId,
                  userId: c.user.id,
                  isActive: true,
                },
                select: { id: true },
              }),
              db.businessMember.findUnique({
                where: {
                  userId_businessId: {
                    userId: c.user.id,
                    businessId: c.businessId,
                  },
                },
                select: { id: true },
              }),
            ]);
            if (!staff || !member)
              throw new BadRequestException("Appointment unavailable");
            return { staffId: staff.id, memberId: member.id };
          };
          const assignment = await ownAssignment();
          const row = await db.appointment.findFirst({
            where: professionalBookingScope(
              c.businessId,
              i.appointmentId,
              c.user.id,
              assignment.staffId,
              assignment.memberId,
            ),
            select: {
              id: true,
              status: true,
              serviceId: true,
              staffMemberId: true,
              locationId: true,
              startsAt: true,
              endsAt: true,
              currency: true,
              price: true,
            },
          });
          const current = await ownAssignment();
          if (
            !row ||
            current.staffId !== assignment.staffId ||
            current.memberId !== assignment.memberId
          )
            throw new BadRequestException("Appointment unavailable");
          return this.safeAppointment(row);
        },
      ),
      this.tool(
        "booking.create",
        "WRITE",
        true,
        [
          "locationId",
          "serviceId",
          "staffMemberId",
          "startsAt",
          "customerId",
          "customerNote",
        ],
        async (i, c) =>
          this.safeAppointment(
            await appointments.create(c.user, c.businessId, i as never),
          ),
      ),
      this.tool(
        "booking.modify",
        "WRITE",
        true,
        [
          "appointmentId",
          "locationId",
          "serviceId",
          "staffMemberId",
          "startsAt",
          "customerNote",
        ],
        async (i, c) => {
          const { appointmentId, ...dto } = i;
          return this.safeAppointment(
            await appointments.update(
              c.user,
              c.businessId,
              String(appointmentId),
              dto as never,
            ),
          );
        },
      ),
      this.tool(
        "booking.cancel",
        "WRITE",
        true,
        ["appointmentId", "reason"],
        async (i, c) =>
          this.safeAppointment(
            await appointments.cancel(
              c.user,
              c.businessId,
              String(i.appointmentId),
              { reason: i.reason ? String(i.reason) : undefined },
            ),
          ),
      ),
      this.tool("inventory.low_stock", "READ", false, [], (_i, c) =>
        inventory.lowStockOverview(c.user, c.businessId),
      ),
      this.tool(
        "financial.forecast_summary",
        "READ",
        false,
        [],
        async (_i, c) => {
          const forecast = await monetization.ledgerForecast(
            c.user,
            c.businessId,
            30,
          );
          return {
            horizonDays: forecast.horizonDays,
            hasMore: forecast.forecasts.length > 20,
            currencies: forecast.forecasts.slice(0, 20).map((row) => {
              if (row.status !== "AVAILABLE")
                return { currency: row.currency, status: row.status };
              const expense = row.operatingExpenseProjection;
              return {
                currency: row.currency,
                status: row.status,
                expenseStatus:
                  expense === null
                    ? "INSUFFICIENT_DATA"
                    : BigInt(expense.netAfterExpenseMinor) < 0n
                      ? "NEGATIVE"
                      : "NON_NEGATIVE",
              };
            }),
          };
        },
      ),
      this.tool(
        "financial.daily_close_status",
        "READ",
        false,
        [],
        async (_i, c) => {
          const report: {
            day: string;
            shifts: {
              closedAt: string | null;
              closingVarianceMinor: string | null;
            }[];
            totals: { operatingExpenseMinor: string }[];
          } = await monetization.dailyClose(c.user, c.businessId);
          let open = 0;
          let balanced = 0;
          let discrepancy = 0;
          for (const shift of report.shifts) {
            if (!shift.closedAt) open++;
            else if (shift.closingVarianceMinor === "0") balanced++;
            else discrepancy++;
          }
          return {
            day: report.day,
            open,
            balanced,
            discrepancy,
            netExpenseRecorded: report.totals.some(
              (total) => total.operatingExpenseMinor !== "0",
            ),
          };
        },
      ),
      this.tool(
        "growth.completed_booking_summary",
        "READ",
        false,
        [],
        (_i, c) => growth.completedBookingSummary(c.user, c.businessId),
      ),
      this.tool("business_intelligence.metrics", "READ", false, [], (_i, c) =>
        businessIntelligence.metrics(c.user, c.businessId),
      ),
      this.tool("business_intelligence.insights", "READ", false, [], (_i, c) =>
        businessIntelligence.insights(c.user, c.businessId),
      ),
      this.tool(
        "business_intelligence.opportunities",
        "READ",
        false,
        [],
        (_i, c) => businessIntelligence.opportunities(c.user, c.businessId),
      ),
      this.tool("business_intelligence.risks", "READ", false, [], (_i, c) =>
        businessIntelligence.risks(c.user, c.businessId),
      ),
      this.tool(
        "business_intelligence.recommendations",
        "READ",
        false,
        [],
        (_i, c) => businessIntelligence.recommendations(c.user, c.businessId),
      ),
      this.tool("marketplace.liquidity", "READ", false, ["window"], (i, c) =>
        marketplaceLiquidity.overview(
          c.user,
          c.businessId,
          String(i.window ?? "ROLLING_30_DAYS") as never,
        ),
      ),
      this.tool("marketplace.supply_gaps", "READ", false, [], (_i, c) =>
        marketplaceLiquidity.gaps(c.user, c.businessId, 20),
      ),
      this.tool("marketplace.demand", "READ", false, [], (_i, c) =>
        marketplaceLiquidity.demand(c.user, c.businessId, 20),
      ),
      this.tool("marketplace.capacity", "READ", false, [], (_i, c) =>
        marketplaceLiquidity.capacity(c.user, c.businessId, 20),
      ),
      this.tool(
        "marketplace.supply_opportunities",
        "READ",
        false,
        [],
        (_i, c) => marketplaceLiquidity.opportunities(c.user, c.businessId, 20),
      ),
      this.tool(
        "professional_intelligence.context",
        "READ",
        false,
        ["professionalId"],
        async (i, c) => {
          if (typeof i.professionalId !== "string" || !i.professionalId.trim())
            throw new BadRequestException("Professional context unavailable");
          const staff = await db.staff.findFirst({
            where: {
              id: i.professionalId,
              businessId: c.businessId,
              userId: c.user.id,
              isActive: true,
            },
            select: { id: true },
          });
          if (!staff)
            throw new BadRequestException("Professional context unavailable");
          return professionalIntelligence.readModel(
            c.user,
            c.businessId,
            staff.id,
          );
        },
      ),
      this.tool(
        "professional_intelligence.timeline",
        "READ",
        false,
        ["professionalId"],
        async (i, c) => {
          if (typeof i.professionalId !== "string" || !i.professionalId.trim())
            throw new BadRequestException("Professional context unavailable");
          const staff = await db.staff.findFirst({
            where: {
              id: i.professionalId,
              businessId: c.businessId,
              userId: c.user.id,
              isActive: true,
            },
            select: { id: true },
          });
          if (!staff)
            throw new BadRequestException("Professional context unavailable");
          const events = await professionalIntelligence.timeline(
            c.user,
            c.businessId,
            staff.id,
          );
          return events
            .slice(0, 20)
            .map(
              ({
                eventType,
                sourceType,
                occurredAt,
              }: {
                eventType: string;
                sourceType: string;
                occurredAt: Date;
              }) => ({
                eventType,
                sourceType,
                occurredAt,
              }),
            );
        },
      ),
      this.tool("beauty_dna.context", "READ", false, ["customerId"], (i, c) =>
        readOwnCustomer(i.customerId, c, (customerId) =>
          beautyDNA.getCustomerBeautyContext(c.user, c.businessId, customerId),
        ),
      ),
      this.tool(
        "customer.service_history",
        "READ",
        false,
        ["customerId"],
        async (i, c) => {
          const customerId = await ownCustomerId(i.customerId, c);
          const result = await db.appointment.findMany({
            where: customerAssistantHistoryScope(
              c.businessId,
              customerId,
              c.user.id,
              new Date(),
            ),
            orderBy: [{ startsAt: "desc" }, { id: "desc" }],
            take: 20,
            select: { id: true, serviceId: true, startsAt: true, status: true },
          });
          await ownCustomerId(customerId, c);
          return result;
        },
      ),
      this.tool("prediction.list", "READ", false, ["customerId"], (i, c) =>
        readOwnCustomer(i.customerId, c, (customerId) =>
          predictions.list(c.user, c.businessId, customerId, 20),
        ),
      ),
      this.tool(
        "prediction.next_service",
        "READ",
        false,
        ["customerId"],
        (i, c) =>
          readOwnCustomer(i.customerId, c, (customerId) =>
            predictions.readOwnCareSuggestion(
              c.user,
              c.businessId,
              customerId,
              "NEXT_LIKELY_SERVICE",
            ),
          ),
      ),
      this.tool(
        "prediction.maintenance_window",
        "READ",
        false,
        ["customerId"],
        (i, c) =>
          readOwnCustomer(i.customerId, c, (customerId) =>
            predictions.readOwnCareSuggestion(
              c.user,
              c.businessId,
              customerId,
              "MAINTENANCE_REFRESH_NEED",
            ),
          ),
      ),
      this.tool("prediction.rebooking", "READ", false, ["customerId"], (i, c) =>
        readOwnCustomer(i.customerId, c, (customerId) =>
          predictions.get(
            c.user,
            c.businessId,
            customerId,
            "REBOOKING_LIKELIHOOD",
          ),
        ),
      ),
    ];
    definitions.forEach((t) => this.tools.set(t.name, t));
  }
  private tool(
    name: string,
    operationType: "READ" | "WRITE",
    requiresConfirmation: boolean,
    inputKeys: readonly string[],
    execute: AgentTool["execute"],
  ): AgentTool {
    return {
      name,
      description: name,
      category: name.split(".")[0]!,
      version: "1",
      permission:
        operationType === "WRITE" ? "appointment:manage" : "appointment:read",
      operationType,
      requiresConfirmation,
      timeoutMs: 5000,
      enabled: true,
      inputKeys,
      execute,
    };
  }
  get(name: string) {
    const tool = this.tools.get(name);
    if (!tool) throw new BadRequestException("Unknown agent tool");
    return tool;
  }
  list() {
    return [...this.tools.values()].map((tool) => {
      const safe = { ...tool };
      delete (safe as Partial<AgentTool>).execute;
      return safe;
    });
  }
  validate(tool: AgentTool, input: Record<string, unknown>) {
    const invalid = Object.keys(input).filter(
      (k) => !tool.inputKeys.includes(k),
    );
    if (invalid.length) throw new BadRequestException("Invalid tool arguments");
    if (
      Object.values(input).some(
        (v) =>
          v !== null && !["string", "number", "boolean"].includes(typeof v),
      )
    )
      throw new BadRequestException("Invalid tool argument value");
  }
  private safeAppointment(value: Record<string, unknown>) {
    return {
      id: value.id,
      status: value.status,
      serviceId: value.serviceId,
      staffMemberId: value.staffMemberId,
      locationId: value.locationId,
      startsAt: value.startsAt,
      endsAt: value.endsAt,
      currency: value.currency,
      price: value.price,
    };
  }
}
