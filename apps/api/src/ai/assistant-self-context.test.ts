import { describe, it, expect, vi } from "vitest";
import { bindAssistantSelfContext } from "./assistant-self-context.js";
import type { AgentPlan } from "./agent.types.js";
const identity = {
  businessId: "b",
  user: { id: "u", email: "u@example.test", role: "CUSTOMER" as const },
};
const msg = { source: "TEXT" as const, content: "hizmet geçmişim" };
const plan: AgentPlan = {
  intent: "BEAUTY_ADVICE",
  goal: "BEAUTY_ADVICE",
  toolName: "customer.service_history",
  arguments: {},
  missingInformation: ["customerId"],
  question: {
    field: "customerId",
    reason: "required",
    priority: 100,
    questionKey: "agent.question.customerId",
  },
};
describe("assistant self binding", () => {
  it("binds only a unique own profile scoped to business", async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: "own" }]);
    const db = { businessCustomer: { findMany } } as never;
    expect(
      await bindAssistantSelfContext(
        db,
        identity,
        "CUSTOMER_BEAUTY",
        msg,
        plan,
      ),
    ).toMatchObject({
      arguments: { customerId: "own" },
      missingInformation: [],
    });
    expect(findMany).toHaveBeenCalledWith({
      where: {
        businessId: "b",
        archivedAt: null,
        mergedIntoId: null,
        userCustomer: { userId: "u" },
      },
      select: { id: true },
      take: 2,
    });
  });
  it("fails closed on missing or ambiguous profile and never rewrites caller arguments", async () => {
    const findMany = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: "a" }, { id: "b" }]);
    const db = { businessCustomer: { findMany } } as never;
    expect(
      await bindAssistantSelfContext(
        db,
        identity,
        "CUSTOMER_BEAUTY",
        msg,
        plan,
      ),
    ).toEqual(plan);
    expect(
      await bindAssistantSelfContext(
        db,
        identity,
        "CUSTOMER_BEAUTY",
        msg,
        plan,
      ),
    ).toEqual(plan);
    expect(
      await bindAssistantSelfContext(
        db,
        identity,
        "CUSTOMER_BEAUTY",
        { ...msg, arguments: { customerId: "foreign" } },
        plan,
      ),
    ).toEqual(plan);
    expect(findMany).toHaveBeenCalledTimes(2);
  });
  it("binds active own professional profile only in professional agent", async () => {
    const findMany = vi.fn().mockResolvedValue([{ id: "self" }]);
    const db = { staff: { findMany } } as never;
    const p: AgentPlan = {
      ...plan,
      intent: "PROFESSIONAL_ASSISTANCE",
      toolName: "professional_intelligence.timeline",
      missingInformation: ["professionalId"],
    };
    expect(
      await bindAssistantSelfContext(
        db,
        identity,
        "PROFESSIONAL_COPILOT",
        msg,
        p,
      ),
    ).toMatchObject({
      arguments: { professionalId: "self" },
      missingInformation: [],
    });
    expect(findMany).toHaveBeenCalledWith({
      where: { businessId: "b", userId: "u", isActive: true },
      select: { id: true },
      take: 2,
    });
    expect(
      await bindAssistantSelfContext(db, identity, "BUSINESS_GROWTH", msg, p),
    ).toEqual(p);
  });
});
