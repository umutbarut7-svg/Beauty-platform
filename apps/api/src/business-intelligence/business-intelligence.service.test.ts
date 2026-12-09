/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, expect, it, vi } from "vitest";
import { BusinessIntelligenceService } from "./business-intelligence.service.js";
import { BusinessIntelligenceEngine } from "./business-intelligence.engine.js";
const owner = { id: "u", email: "u@test", role: "BUSINESS_OWNER" as const };
function setup() {
  const tx: any = {
    $queryRawUnsafe: vi.fn(),
    businessMetricObservation: { findUnique: vi.fn(), create: vi.fn() },
    businessMetricDefinition: {
      upsert: vi.fn().mockResolvedValue({ id: "d" }),
    },
  };
  const db: any = {
    businessMember: {
      findUnique: vi.fn().mockResolvedValue({ role: "OWNER" }),
    },
    businessIntelligenceProfile: { findUnique: vi.fn() },
    businessMetricSnapshot: { findMany: vi.fn() },
    businessInsight: { findMany: vi.fn() },
    businessOpportunity: { findMany: vi.fn() },
    businessRiskSignal: { findMany: vi.fn() },
    businessGrowthRecommendation: { findMany: vi.fn() },
    businessGrowthExperiment: { findFirst: vi.fn(), update: vi.fn() },
    businessGrowthExperimentResult: { create: vi.fn() },
    businessBenchmark: { findFirst: vi.fn() },
    businessIntelligenceVersion: { findMany: vi.fn() },
    appointment: { findFirst: vi.fn().mockResolvedValue({ id: "a" }) },
    $transaction: vi.fn((cb) => cb(tx)),
  };
  return {
    db,
    tx,
    s: new BusinessIntelligenceService(db, new BusinessIntelligenceEngine()),
  };
}
describe("BusinessIntelligenceService", () => {
  it("denies cross-tenant reads and writes", async () => {
    const { db, s } = setup();
    db.businessMember.findUnique.mockResolvedValue(null);
    await expect(s.metrics(owner, "other")).rejects.toThrow("denied");
  });
  it("returns insufficient overview instead of invented metrics", async () => {
    const { db, s } = setup();
    db.businessIntelligenceProfile.findUnique.mockResolvedValue(null);
    await expect(s.overview(owner, "b")).resolves.toEqual({
      status: "INSUFFICIENT_DATA",
      profile: null,
    });
  });
  it("ingests source evidence idempotently", async () => {
    const { tx, s } = setup();
    tx.businessMetricObservation.findUnique.mockResolvedValue({ id: "old" });
    await expect(
      s.ingest(owner, "b", {
        eventId: "e",
        metric: "BOOKINGS",
        value: 1,
        sourceEntityType: "BOOKING",
        sourceEntityId: "a",
        observedAt: new Date(),
        source: "OBSERVED",
      }),
    ).resolves.toEqual({ status: "DUPLICATE" });
    expect(tx.businessMetricObservation.create).not.toHaveBeenCalled();
    expect(tx.$queryRawUnsafe).toHaveBeenCalledOnce();
  });
  it("rejects malformed and cross-tenant booking evidence", async () => {
    const { db, s } = setup();
    db.appointment.findFirst.mockResolvedValue(null);
    await expect(
      s.ingest(owner, "b", {
        eventId: "event-1",
        metric: "BOOKINGS",
        value: 1,
        sourceEntityType: "BOOKING",
        sourceEntityId: "other-tenant-appointment",
        observedAt: new Date(),
        source: "OBSERVED",
      }),
    ).rejects.toThrow("does not belong to tenant");
    await expect(
      s.ingest(owner, "b", {
        eventId: "",
        metric: "BOOKINGS",
        value: Number.NaN,
        sourceEntityType: "UNKNOWN",
        sourceEntityId: "x",
        observedAt: new Date("invalid"),
        source: "OBSERVED",
      }),
    ).rejects.toThrow("Malformed");
  });
  it("rejects an oversized comparison window before publishing partial metrics", async () => {
    const { db, s } = setup();
    db.appointment.findMany = vi.fn().mockResolvedValue(Array(10_001));

    await expect(s.recalculate(owner, "b", "MONTHLY")).rejects.toThrow(
      "Select a shorter window",
    );
    expect(db.appointment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10_001 }),
    );
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("keeps missing data distinct from a measured zero", () => {
    const { s } = setup();
    const missing = (s as any).points([], []);
    expect(
      missing.find((x: any) => x.category === "BOOKINGS").value,
    ).toBeNull();
    const measured = [
      {
        status: "COMPLETED",
        price: 10,
        currency: "TRY",
        businessCustomerId: "c",
      },
    ];
    const points = (s as any).points([], measured);
    expect(points.find((x: any) => x.category === "BOOKINGS").value).toBe(0);
    expect(points.find((x: any) => x.category === "REVENUE").value).toBeNull();
  });
  it.each([
    [["TRY", "EUR"], []],
    [["TRY"], ["EUR"]],
    [["TRY"], [null]],
  ])(
    "withholds monetary indicators for incomparable currencies (%j, %j)",
    (current, previous) => {
      const { s } = setup();
      const rows = (currencies: Array<string | null>) =>
        currencies.map((currency) => ({
          status: "COMPLETED",
          price: 100,
          currency,
        }));
      const points = (s as any).points(rows(current), rows(previous));
      for (const category of ["REVENUE", "AVERAGE_TICKET"]) {
        expect(points.find((x: any) => x.category === category)).toMatchObject({
          value: null,
          previousValue: null,
        });
      }
      expect(points.find((x: any) => x.category === "BOOKINGS").value).toBe(
        current.length,
      );
    },
  );
  it("does not treat completed appointment prices as verified revenue", () => {
    const { s } = setup();
    const completed = {
      status: "COMPLETED",
      price: 1000,
      currency: "TRY",
      businessCustomerId: "c",
    };
    const points = (s as any).points([completed], [completed]);
    for (const category of ["REVENUE", "AVERAGE_TICKET"]) {
      expect(points.find((x: any) => x.category === category)).toMatchObject({
        value: null,
        previousValue: null,
      });
    }
  });

  it("uses distinct completed customers for repeat booking rate", () => {
    const { s } = setup();
    const rows = [
      { status: "COMPLETED", businessCustomerId: "a" },
      { status: "COMPLETED", businessCustomerId: "a" },
      { status: "COMPLETED", businessCustomerId: "b" },
      { status: "CANCELLED", businessCustomerId: "b" },
      { status: "NO_SHOW", businessCustomerId: "c" },
    ];
    const points = (s as any).points(rows, []);
    expect(
      points.find((x: any) => x.category === "REPEAT_CUSTOMERS"),
    ).toMatchObject({
      value: 0.5,
      sampleSize: 2,
      previousValue: null,
      source: "DERIVED",
    });
    expect((s as any).unit("REPEAT_CUSTOMERS")).toBe("RATIO");
  });

  it("withholds repeat rate if completed customer identities are missing", () => {
    const { s } = setup();
    const points = (s as any).points(
      [
        { status: "COMPLETED", businessCustomerId: "a" },
        { status: "COMPLETED", businessCustomerId: null },
      ],
      [],
    );
    expect(
      points.find((x: any) => x.category === "REPEAT_CUSTOMERS"),
    ).toMatchObject({
      value: null,
      sampleSize: 0,
    });
  });

  it("reads only current-version metrics and derived recommendations", async () => {
    const { s, db } = setup();
    await Promise.all([
      s.metrics(owner, "b"),
      s.insights(owner, "b"),
      s.opportunities(owner, "b"),
      s.risks(owner, "b"),
      s.recommendations(owner, "b"),
    ]);
    for (const table of [
      db.businessMetricSnapshot,
      db.businessInsight,
      db.businessOpportunity,
      db.businessRiskSignal,
      db.businessGrowthRecommendation,
    ]) {
      expect(table.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            businessId: "b",
            calculationVersion: "business-rules-v2-evidence",
          }),
        }),
      );
    }
  });

  it("does not report availability for an unrecalculated profile", async () => {
    const { s, db } = setup();
    db.businessIntelligenceProfile.findUnique.mockResolvedValue({ version: 1 });
    db.businessMetricSnapshot.findMany.mockResolvedValue([]);
    expect(await s.overview(owner, "b")).toMatchObject({
      status: "INSUFFICIENT_DATA",
    });
  });
  it("rejects invalid experiment transitions", async () => {
    const { db, s } = setup();
    db.businessGrowthExperiment.findFirst.mockResolvedValue({
      status: "DRAFT",
    });
    await expect(
      s.transitionExperiment(owner, "b", "e", "COMPLETED"),
    ).rejects.toThrow("Invalid");
  });
  it("prevents confirmation bypass and prohibited autonomy", () => {
    const { s } = setup();
    expect(() => s.assertAction("SEND_CUSTOMER_MESSAGE")).toThrow(
      "confirmation",
    );
    expect(() => s.assertAction("TRANSFER_FUNDS", true)).toThrow("prohibited");
  });
  it("does not leak small benchmark cohorts", async () => {
    const { db, s } = setup();
    db.businessBenchmark.findFirst.mockResolvedValue({
      cohortSize: 2,
      privacyThreshold: 5,
      aggregateValue: 99,
    });
    await expect(s.benchmark(owner, "b", "REVENUE")).resolves.toEqual({
      status: "INSUFFICIENT_BENCHMARK_DATA",
      metric: "REVENUE",
      value: null,
    });
  });
  it("rejects invalid metric taxonomy at the service boundary", async () => {
    const { s } = setup();
    await expect(
      s.benchmark(owner, "b", "VANITY_SCORE" as any),
    ).rejects.toThrow("Invalid metric");
  });
  it("keeps a completed experiment result immutable", async () => {
    const { db, s } = setup();
    db.businessGrowthExperiment.findFirst.mockResolvedValue({
      status: "COMPLETED",
      expectedDirection: "INCREASE",
      result: { id: "existing" },
    });
    await expect(s.result(owner, "b", "e", 10, 12, 20)).rejects.toThrow(
      "immutable",
    );
  });
});
