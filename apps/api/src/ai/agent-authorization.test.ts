import { describe, expect, it, vi } from "vitest";
import { AgentAuthorizationService } from "./agent-authorization.service.js";
import type { AgentIdentity } from "./agent.types.js";

const identity = {
  businessId: "business_a",
  user: { id: "user_a", role: "CUSTOMER" },
} as AgentIdentity;
function fixture(isPublic = true, member = false) {
  const business = vi.fn().mockResolvedValue({ id: "business_a", isPublic });
  const membership = vi
    .fn()
    .mockResolvedValue(member ? { id: "member_a" } : null);
  const session = vi.fn().mockResolvedValue(null);
  const service = new AgentAuthorizationService({
    business: { findFirst: business },
    businessMember: { findUnique: membership },
    agentSession: { findFirst: session },
  } as never);
  return { service, business, membership, session };
}
describe("AI authorization boundaries", () => {
  it.each(["BUSINESS_GROWTH", "PROFESSIONAL_COPILOT"] as const)(
    "denies nonmembers access to %s",
    async (kind) => {
      const { service } = fixture();
      await expect(service.assertSessionAccess(identity, kind)).rejects.toThrow(
        "Agent access denied",
      );
    },
  );
  it("denies private business access without membership", async () => {
    await expect(
      fixture(false).service.assertSessionAccess(identity, "CUSTOMER_BEAUTY"),
    ).rejects.toThrow("Agent access denied");
  });
  it("allows public customer session access", async () => {
    await expect(
      fixture().service.assertSessionAccess(identity, "CUSTOMER_BEAUTY"),
    ).resolves.toBeUndefined();
  });
  it("denies missing or inactive business", async () => {
    const { service, business } = fixture();
    business.mockResolvedValue(null);
    await expect(
      service.assertSessionAccess(identity, "CUSTOMER_BEAUTY"),
    ).rejects.toThrow("Business not found");
    expect(business).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "business_a", status: "ACTIVE" },
      }),
    );
  });
  it("scopes session lookup to both tenant and user", async () => {
    const { service, session } = fixture();
    await expect(
      service.assertOwnSession(identity, "session_other"),
    ).rejects.toThrow("Agent session not found");
    expect(session).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: "session_other",
          businessId: "business_a",
          userId: "user_a",
        },
      }),
    );
  });
  it.each([
    "CUSTOMER_BEAUTY",
    "BUSINESS_GROWTH",
    "PROFESSIONAL_COPILOT",
  ] as const)("denies booking writes and unknown tools for %s", (kind) => {
    const { service } = fixture();
    for (const name of [
      "booking.create",
      "booking.modify",
      "booking.cancel",
      "unknown.tool",
    ])
      expect(service.toolAllowed(kind, name)).toBe(false);
  });
  it("denies cross-agent tools", () => {
    const { service } = fixture();
    expect(
      service.toolAllowed("CUSTOMER_BEAUTY", "business_intelligence.insights"),
    ).toBe(false);
    expect(service.toolAllowed("BUSINESS_GROWTH", "beauty_dna.context")).toBe(
      false,
    );
    expect(
      service.toolAllowed("PROFESSIONAL_COPILOT", "marketplace.demand"),
    ).toBe(false);
  });
});
