import "reflect-metadata";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MvpExternalGuard } from "./visual.service.js";

afterEach(() => vi.unstubAllEnvs());

function fixture() {
  vi.stubEnv("STAGE33_MVP_ENABLED", "true");
  const db = {
    aIKillSwitch: { findFirst: vi.fn(async (): Promise<unknown> => null) },
    $transaction: vi.fn(),
  };
  const abuse = { consume: vi.fn() };
  const safety = { evaluate: vi.fn(() => ({ allowed: true })) };
  const guard = new MvpExternalGuard(
    db as never,
    abuse as never,
    safety as never,
  );
  return { db, abuse, guard };
}

describe("external AI tenant stop boundary", () => {
  it("checks global and exact tenant targets before paid admission", async () => {
    const { db, abuse, guard } = fixture();
    db.aIKillSwitch.findFirst.mockResolvedValueOnce({ id: "tenant-stop" });
    await expect(
      guard.consume("owner", "hair", "MVP_SEMANTIC", "pilot"),
    ).rejects.toThrow("AI_CAPABILITY_DISABLED");
    expect(db.aIKillSwitch.findFirst).toHaveBeenCalledWith({
      where: {
        enabled: true,
        OR: [
          { businessId: null, scope: "GLOBAL", target: "*" },
          { businessId: null, scope: "AGENT_TYPE", target: "MVP_SEMANTIC" },
          { businessId: "pilot", scope: "TENANT", target: "pilot" },
          {
            businessId: "pilot",
            scope: "AGENT_TYPE",
            target: "MVP_SEMANTIC",
          },
        ],
      },
    });
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(abuse.consume).not.toHaveBeenCalled();
  });

  it("preserves global-only controls for unscoped customer photo analysis", async () => {
    const { db, guard } = fixture();
    await guard.assertEnabled("MVP_VISUAL");
    expect(db.aIKillSwitch.findFirst).toHaveBeenCalledWith({
      where: {
        enabled: true,
        OR: [
          { businessId: null, scope: "GLOBAL", target: "*" },
          { businessId: null, scope: "AGENT_TYPE", target: "MVP_VISUAL" },
        ],
      },
    });
  });

  it("fails closed on an unavailable kill-switch database", async () => {
    const { db, abuse, guard } = fixture();
    db.aIKillSwitch.findFirst.mockRejectedValueOnce(new Error("unavailable"));
    await expect(
      guard.consume("owner", "hair", "MVP_SEMANTIC", "pilot"),
    ).rejects.toThrow("unavailable");
    expect(abuse.consume).not.toHaveBeenCalled();
  });
});
