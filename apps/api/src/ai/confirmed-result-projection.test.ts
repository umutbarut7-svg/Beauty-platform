import { describe, expect, it, vi } from "vitest";
import { projectConfirmedResult } from "./confirmed-result-projection.js";

describe("confirmed result projection", () => {
  it("returns only the sanitized result", () => {
    const raw = { id: "appointment", token: "private" };
    const sanitized = { id: "appointment", token: "[REDACTED]" };
    const safety = {
      evaluate: vi.fn().mockReturnValue({ allowed: true, sanitized }),
    };
    expect(projectConfirmedResult(safety, raw)).toEqual({
      result: sanitized,
      withheld: false,
    });
    expect(safety.evaluate).toHaveBeenCalledWith(raw);
  });

  it("withholds a blocked result rather than exposing its data", () => {
    const safety = {
      evaluate: vi.fn().mockReturnValue({
        allowed: false,
        sanitized: { secret: "private" },
      }),
    };
    expect(projectConfirmedResult(safety, { secret: "private" })).toEqual({
      result: { status: "DETAILS_WITHHELD" },
      withheld: true,
    });
  });

  it("withholds details if screening itself fails", () => {
    const safety = {
      evaluate: vi.fn().mockImplementation(() => {
        throw new Error("Serialization failed");
      }),
    };
    expect(projectConfirmedResult(safety, 1n)).toEqual({
      result: { status: "DETAILS_WITHHELD" },
      withheld: true,
    });
  });
});
