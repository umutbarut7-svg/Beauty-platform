import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertSemanticPilotTenant,
  reviewedPilotCatalog,
  reviewedPilotQuery,
} from "./semantic-pilot-data.js";

afterEach(() => vi.unstubAllEnvs());

function configure() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED", "true");
  vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("MVP_AI_PILOT_REVIEWED_CATALOG_DIGESTS", "");
}

describe("production semantic pilot data boundary", () => {
  it("denies other tenants and missing pilot configuration", () => {
    configure();
    expect(() => assertSemanticPilotTenant("other")).toThrow("DATA_REVIEW");
    expect(() => assertSemanticPilotTenant()).toThrow("DATA_REVIEW");
    vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED", "false");
    expect(() => assertSemanticPilotTenant("pilot")).toThrow("DATA_REVIEW");
  });

  it("requires an exact reviewed catalog digest and rejects changed content", () => {
    configure();
    const input = "Synthetic salon\nHaircut\nPublic description";
    const digest = createHash("sha256")
      .update(JSON.stringify(["pilot", "service", input]))
      .digest("hex");
    expect(() => reviewedPilotCatalog("pilot", "service", input)).toThrow(
      "DATA_REVIEW",
    );
    vi.stubEnv("MVP_AI_PILOT_REVIEWED_CATALOG_DIGESTS", digest);
    expect(reviewedPilotCatalog("pilot", "service", input)).toBe(input);
    expect(() =>
      reviewedPilotCatalog("pilot", "service", input + " changed"),
    ).toThrow("DATA_REVIEW");
    expect(() => reviewedPilotCatalog("pilot", "different", input)).toThrow(
      "DATA_REVIEW",
    );
    expect(() => reviewedPilotCatalog("other", "service", input)).toThrow(
      "DATA_REVIEW",
    );
    vi.stubEnv("MVP_AI_PILOT_REVIEWED_CATALOG_DIGESTS", digest + ",invalid");
    expect(() => reviewedPilotCatalog("pilot", "service", input)).toThrow(
      "DATA_REVIEW",
    );
  });

  it("sends only canonical approved service terms, not free text", () => {
    configure();
    expect(reviewedPilotQuery(" SAÇ KESİMİ ", "pilot")).toBe("saç kesimi");
    for (const input of [
      "saç kesimi customer@example.test",
      "saç bakımı 05550000000",
      "Müşteri notu",
      "randevu bilgisi",
    ]) {
      expect(() => reviewedPilotQuery(input, "pilot")).toThrow("DATA_REVIEW");
    }
    expect(() => reviewedPilotQuery("fön")).toThrow("DATA_REVIEW");
  });

  it("preserves the existing isolated test transport behavior", () => {
    vi.stubEnv("NODE_ENV", "test");
    expect(reviewedPilotQuery("synthetic free text")).toBe(
      "synthetic free text",
    );
    expect(reviewedPilotCatalog("fixture", "service", "synthetic")).toBe(
      "synthetic",
    );
  });
});
