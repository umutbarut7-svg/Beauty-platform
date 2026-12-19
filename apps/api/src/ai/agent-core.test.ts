import { describe, expect, it, vi } from "vitest";
import { AgentPlanner } from "./planner.service.js";
import { AgentPolicyEngine } from "./policy-engine.service.js";
import { ContextBuilder } from "./context-builder.service.js";
import {
  DeterministicModelProvider,
  ModelRouter,
} from "./model-router.service.js";
import { AgentStateService } from "./agent-state.service.js";
import type { AgentLimits, AgentTool } from "./agent.types.js";
const limits: AgentLimits = {
  maxPlannerSteps: 4,
  maxToolCalls: 8,
  maxWriteActions: 1,
  maxContextSize: 100,
  maxTokens: 100,
  maxExecutionTimeMs: 1000,
  maxRetries: 2,
  maxEstimatedCostMicros: 1000,
};
const tool = (overrides: Partial<AgentTool> = {}): AgentTool => ({
  name: "booking.create",
  description: "",
  category: "booking",
  version: "1",
  permission: "appointment:manage",
  operationType: "WRITE",
  requiresConfirmation: true,
  timeoutMs: 10,
  enabled: true,
  inputKeys: [],
  execute: vi.fn(),
  ...overrides,
});
describe("agent core", () => {
  it.each([
    ["Gün sonu kasa kontrolü", "financial.daily_close_status"],
    ["Müşteri edinim özeti", "growth.completed_booking_summary"],
    ["Gelir ve gider tahmini", "financial.forecast_summary"],
    ["Düşük stoktaki ürünler", "inventory.low_stock"],
  ])(
    "routes the business operations prompt %s to its read tool",
    (content, expected) => {
      const planner = new AgentPlanner();
      expect(
        planner.plan({ source: "TEXT", content }, "BUSINESS_GROWTH"),
      ).toMatchObject({
        intent: "BUSINESS_INSIGHT",
        toolName: expected,
        arguments: {},
      });
      expect(
        planner.plan({ source: "TEXT", content }, "CUSTOMER_BEAUTY").toolName,
      ).not.toBe(expected);
    },
  );
  it.each([
    ["İşletmemin performansı nasıl?", "business_intelligence.insights"],
    ["How can I increase revenue?", "business_intelligence.recommendations"],
    [
      "Daha fazla müşteri kazanmak istiyorum",
      "business_intelligence.opportunities",
    ],
    ["Boş randevularımı nasıl doldurabilirim?", "marketplace.capacity"],
    ["Hangi hizmetler talep görüyor?", "marketplace.demand"],
  ])("routes business request %s", (content, expected) => {
    const plan = new AgentPlanner().plan(
      { source: "TEXT", content },
      "BUSINESS_GROWTH",
    );
    expect(plan.intent).toBe("BUSINESS_INSIGHT");
    expect(plan.toolName).toBe(expected);
  });
  it.each([
    "boş randevu ve müşteri talebi",
    "işletme hakkında",
    "randevu iptal",
  ])("does not guess a business tool for %s", (content) => {
    const plan = new AgentPlanner().plan(
      { source: "TEXT", content },
      "BUSINESS_GROWTH",
    );
    expect(plan.intent).toBe("UNKNOWN");
    expect(plan.toolName).toBeUndefined();
  });
  it("routes a question about empty appointment slots to a read tool", () => {
    expect(
      new AgentPlanner().plan(
        { source: "TEXT", content: "boş randevu" },
        "BOOKING",
      ).toolName,
    ).toBe("availability.check");
  });
  it("binds the entered service to a bounded read-only customer discovery call", () => {
    const planner = new AgentPlanner();
    expect(
      planner.plan(
        { source: "TEXT", content: "Hizmet bul: SAÇ KESİMİ" },
        "CUSTOMER_BEAUTY",
      ),
    ).toMatchObject({
      intent: "DISCOVER_SERVICE",
      toolName: "discovery.search",
      arguments: { service: "saç kesimi", entityType: "SERVICE", limit: 20 },
      missingInformation: [],
    });
  });
  it("requests a missing service without searching the general catalog", () => {
    expect(
      new AgentPlanner().plan(
        { source: "TEXT", content: "Hizmet bul:" },
        "CUSTOMER_BEAUTY",
      ),
    ).toMatchObject({
      arguments: {},
      missingInformation: ["service"],
      question: { field: "service" },
    });
  });
  it("produces UNKNOWN and asks for the highest-information missing field", () => {
    const planner = new AgentPlanner();
    expect(planner.plan({ source: "TEXT", content: "hello" }).intent).toBe(
      "UNKNOWN",
    );
    const plan = planner.plan({
      source: "TEXT",
      content: "book",
      intent: "CREATE_BOOKING",
      arguments: {},
    });
    expect(plan.question?.field).toBe("locationId");
    expect(plan.missingInformation).toHaveLength(4);
  });
  it.each(["TEXT", "VOICE", "PHOTO"] as const)(
    "accepts %s through one structured planner",
    (source) => {
      expect(
        new AgentPlanner().plan({ source, content: "salon bul" }).intent,
      ).toBe("DISCOVER_SERVICE");
    },
  );
  it("separates read from confirmed writes and enforces limits", () => {
    const policy = new AgentPolicyEngine();
    expect(
      policy.evaluate({
        tool: tool(),
        authenticated: true,
        sameTenant: true,
        confirmed: false,
        missing: [],
        toolCalls: 0,
        writeActions: 0,
        limits,
      }).decision,
    ).toBe("REQUIRE_CONFIRMATION");
    expect(
      policy.evaluate({
        tool: tool({ operationType: "READ", requiresConfirmation: false }),
        authenticated: true,
        sameTenant: true,
        confirmed: false,
        missing: [],
        toolCalls: 0,
        writeActions: 0,
        limits,
      }).decision,
    ).toBe("ALLOW");
    expect(
      policy.evaluate({
        tool: tool(),
        authenticated: true,
        sameTenant: false,
        confirmed: true,
        missing: [],
        toolCalls: 0,
        writeActions: 0,
        limits,
      }).decision,
    ).toBe("DENY");
    expect(
      policy.evaluate({
        tool: tool(),
        authenticated: true,
        sameTenant: true,
        confirmed: true,
        missing: [],
        toolCalls: 8,
        writeActions: 0,
        limits,
      }).code,
    ).toBe("AGENT_LIMIT_EXCEEDED");
  });
  it("denies disabled tools", () =>
    expect(
      new AgentPolicyEngine().evaluate({
        tool: tool({ enabled: false }),
        authenticated: true,
        sameTenant: true,
        confirmed: true,
        missing: [],
        toolCalls: 0,
        writeActions: 0,
        limits,
      }).code,
    ).toBe("TOOL_DISABLED"));
  it("denies an ungranted tool permission", () =>
    expect(
      new AgentPolicyEngine().evaluate({
        tool: tool(),
        authenticated: true,
        sameTenant: true,
        permissionGranted: false,
        confirmed: true,
        missing: [],
        toolCalls: 0,
        writeActions: 0,
        limits,
      }).code,
    ).toBe("TOOL_PERMISSION_DENIED"));
  it("minimizes old conversation turns", () => {
    const result = new ContextBuilder().build(
      { activeGoal: "BOOK" },
      Array.from({ length: 9 }, (_, i) => ({
        role: "USER",
        content: String(i),
      })),
      ["discovery.search"],
      1000,
    );
    expect(result.latestTurns).toHaveLength(4);
    expect(result.latestTurns[0]?.content).toBe("5");
  });
  it("routes deterministically without external credentials", async () => {
    const provider = new DeterministicModelProvider();
    const result = await new ModelRouter(provider)
      .route("INTENT")
      .complete({ task: "INTENT", input: "  İŞLETME  " });
    expect(result).toEqual({ value: "işletme", provider: "DETERMINISTIC" });
  });
  it("allows only deterministic state transitions", () => {
    const state = new AgentStateService({} as never);
    expect(() =>
      state.assertTransition("ACTIVE", "NEEDS_CONFIRMATION"),
    ).not.toThrow();
    expect(() => state.assertTransition("COMPLETED", "ACTIVE")).toThrow();
  });
  it("lets only one request enter execution from the same confirmation state", async () => {
    const session = {
      id: "session",
      businessId: "business",
      userId: "owner",
      status: "NEEDS_CONFIRMATION" as const,
    };
    let currentStatus: string = session.status;
    const updateManyAndReturn = vi.fn(async ({ where, data }) => {
      if (where.status !== currentStatus) return [];
      currentStatus = data.status;
      return [{ ...session, ...data }];
    });
    const state = new AgentStateService({
      agentSession: { updateManyAndReturn },
    } as never);
    const [first, second] = await Promise.allSettled([
      state.transition(session, "EXECUTING"),
      state.transition(session, "EXECUTING"),
    ]);
    expect(first).toMatchObject({
      status: "fulfilled",
      value: { status: "EXECUTING" },
    });
    expect(second).toMatchObject({
      status: "rejected",
      reason: { message: "Agent session state changed" },
    });
    expect(updateManyAndReturn).toHaveBeenCalledWith({
      where: session,
      data: { status: "EXECUTING" },
    });
  });
});
