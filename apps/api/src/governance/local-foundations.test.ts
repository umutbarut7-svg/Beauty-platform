import { describe, expect, it } from "vitest";
import { permitsConsent } from "./consent-guard.js";
import { validRetentionWindow } from "./retention-guard.js";
import {
  requestReplayMatches,
  subjectMatches,
  transitionReplayMatches,
} from "./privacy-guard.js";

const scope = {
  businessId: "b",
  marketId: "m",
  subjectId: "s",
  purpose: "care",
  noticeVersion: "1",
};
const now = new Date("2026-12-07T12:00:00Z");
const grant = {
  ...scope,
  status: "GRANTED",
  createdAt: now,
  grantedAt: now,
  withdrawnAt: null,
};
describe("governance foundations", () => {
  it("accepts exact consent", () =>
    expect(permitsConsent(scope, grant, now)).toBe(true));
  it("denies missing consent", () =>
    expect(permitsConsent(scope, null, now)).toBe(false));
  it("denies foreign tenant", () =>
    expect(permitsConsent(scope, { ...grant, businessId: "other" }, now)).toBe(
      false,
    ));
  it("denies outdated notice", () =>
    expect(permitsConsent(scope, { ...grant, noticeVersion: "0" }, now)).toBe(
      false,
    ));
  it("denies withdrawal", () =>
    expect(permitsConsent(scope, { ...grant, withdrawnAt: now }, now)).toBe(
      false,
    ));
  it("denies future grant", () =>
    expect(
      permitsConsent(
        scope,
        { ...grant, grantedAt: new Date(now.getTime() + 1) },
        now,
      ),
    ).toBe(false));
  it("accepts valid retention window", () =>
    expect(validRetentionWindow(now, now, 30)).toBe(true));
  it("rejects invalid dates", () =>
    expect(validRetentionWindow(new Date(NaN), now, 30)).toBe(false));
  it("rejects negative duration", () =>
    expect(validRetentionWindow(now, now, -1)).toBe(false));
  it("rejects fractional duration", () =>
    expect(validRetentionWindow(now, now, 0.5)).toBe(false));
  it("rejects future creation", () =>
    expect(validRetentionWindow(new Date(now.getTime() + 1), now, 30)).toBe(
      false,
    ));
  it("rejects overflow", () =>
    expect(validRetentionWindow(now, now, Number.MAX_SAFE_INTEGER)).toBe(
      false,
    ));
  it("checks subject binding", () => {
    expect(subjectMatches(scope, scope)).toBe(true);
    expect(subjectMatches(scope, { ...scope, subjectId: "other" })).toBe(false);
    expect(subjectMatches(scope, null)).toBe(false);
  });
  it("checks request replay identity", () => {
    const r = {
      ...scope,
      type: "ACCESS",
      requestedBy: "u",
      idempotencyKey: "k",
    };
    expect(requestReplayMatches(r, r)).toBe(true);
    expect(requestReplayMatches(r, { ...r, requestedBy: "other" })).toBe(false);
  });
  it("checks transition replay identity", () => {
    const r = {
      businessId: "b",
      requestId: "r",
      toState: "APPROVED",
      reason: "verified",
      actorId: "u",
      idempotencyKey: "k",
    };
    expect(transitionReplayMatches(r, r)).toBe(true);
    expect(transitionReplayMatches(r, { ...r, toState: "REJECTED" })).toBe(
      false,
    );
  });
});
