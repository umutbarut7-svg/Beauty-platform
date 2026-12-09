import { afterEach, describe, expect, it, vi } from "vitest";
import {
  pilotCatalogDigest,
  pilotCatalogRevision,
  reviewedPilotCatalog,
} from "./semantic-pilot-data.js";

afterEach(() => vi.unstubAllEnvs());

describe("semantic catalog revision identity", () => {
  const date = new Date("2026-01-01T00:00:00Z");
  const later = new Date("2026-01-02T00:00:00Z");

  it("keeps repeated indexing requests on one source and model revision", () => {
    const revision = pilotCatalogRevision(
      "b",
      "s",
      "text",
      "model",
      date,
      date,
    );
    expect(revision).toMatch(/^[a-f0-9]{64}$/);
    expect(
      pilotCatalogRevision("b", "s", "text", "model", date, date),
    ).toBe(revision);
    for (const changed of [
      pilotCatalogRevision("other", "s", "text", "model", date, date),
      pilotCatalogRevision("b", "other", "text", "model", date, date),
      pilotCatalogRevision("b", "s", "changed", "model", date, date),
      pilotCatalogRevision("b", "s", "text", "new", date, date),
      pilotCatalogRevision("b", "s", "text", "model", later, date),
      pilotCatalogRevision("b", "s", "text", "model", date, later),
    ])
      expect(changed).not.toBe(revision);
  });

  it("uses the exact same review digest for preview and provider admission", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_ENABLED", "true");
    vi.stubEnv("MVP_AI_LIVE_EMBEDDING_PILOT_BUSINESS_ID", "b");
    vi.stubEnv(
      "MVP_AI_PILOT_REVIEWED_CATALOG_DIGESTS",
      pilotCatalogDigest("b", "s", "text"),
    );
    expect(reviewedPilotCatalog("b", "s", "text")).toBe("text");
    expect(() => reviewedPilotCatalog("b", "s", "changed")).toThrow(
      "DATA_REVIEW",
    );
  });
});
