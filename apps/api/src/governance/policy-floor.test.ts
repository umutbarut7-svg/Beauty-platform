import { describe, expect, it } from "vitest";
import { applyPolicyFloor } from "./policy-floor.js";

describe("mandatory governance floor", () => {
  it("preserves mandatory block", () => {
    expect(applyPolicyFloor("ALLOW", ["BLOCK"], false)).toBe("BLOCK");
  });
  it("preserves mandatory review", () => {
    expect(applyPolicyFloor("ALLOW", ["REVIEW"], false)).toBe("REVIEW");
  });
  it("preserves stricter local block", () => {
    expect(applyPolicyFloor("BLOCK", ["ALLOW"], false)).toBe("BLOCK");
  });
  it("requires review for high risk", () => {
    expect(applyPolicyFloor("ALLOW", [], true)).toBe("REVIEW");
  });
  it("never weakens a block for high risk", () => {
    expect(applyPolicyFloor("BLOCK", [], true)).toBe("BLOCK");
  });
  it("allows ordinary authorized operations", () => {
    expect(applyPolicyFloor("ALLOW", ["ALLOW"], false)).toBe("ALLOW");
  });
  it("is independent of mandatory decision order", () => {
    expect(applyPolicyFloor("ALLOW", ["REVIEW", "BLOCK"], false)).toBe(
      applyPolicyFloor("ALLOW", ["BLOCK", "REVIEW"], false),
    );
  });
});
