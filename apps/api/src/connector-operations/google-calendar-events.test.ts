import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleCalendarEventsService } from "./google-calendar-events.js";
import {
  oauthAllowedForBusiness,
  oauthConfig,
} from "../connectors/google-oauth.js";

const user = {
  id: "actor",
  email: "owner@example.test",
  role: "BUSINESS_OWNER" as const,
};
const pilotId = "approved-secondary@group.calendar.google.com";
const appointment = {
  id: "appointment",
  startsAt: new Date("2099-01-01T10:00:00Z"),
  endsAt: new Date("2099-01-01T10:30:00Z"),
  customerNote: "never sent",
  customer: { email: "customer@example.test" },
};

function fixture() {
  vi.stubEnv("ORZELL_GOOGLE_CALENDAR_EVENTS_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_BUSINESS_ID", "tenant");
  vi.stubEnv("ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_CALENDAR_ID", pilotId);
  const transport = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", transport);
  const assertBusinessAccess = vi.fn().mockResolvedValue(undefined);
  const getAccessToken = vi.fn().mockResolvedValue("synthetic");
  const findFirst = vi.fn().mockResolvedValue(appointment);
  const findMany = vi.fn().mockResolvedValue([appointment]);
  const record = vi.fn().mockResolvedValue(undefined);
  const service = new GoogleCalendarEventsService(
    { assertBusinessAccess } as never,
    { getAccessToken } as never,
    { appointment: { findFirst, findMany } } as never,
    { record } as never,
  );
  const approval = async () => {
    const [item] = (await service.candidates(user, "tenant")).items;
    return {
      appointmentId: item!.appointmentId,
      fingerprint: item!.fingerprint,
      approved: true as const,
    };
  };
  return {
    service,
    transport,
    findFirst,
    findMany,
    getAccessToken,
    record,
    approval,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Google Calendar event projection pilot", () => {
  it("restricts owned-events OAuth consent to a fixed secondary calendar and tenant", () => {
    fixture();
    const config = oauthConfig("GOOGLE_CALENDAR_EVENTS", {
      ORZELL_GOOGLE_CALENDAR_EVENTS_OAUTH_ENABLED: "true",
      ORZELL_GOOGLE_CALENDAR_EVENTS_OAUTH_CLIENT_ID:
        "synthetic.apps.googleusercontent.com",
      ORZELL_GOOGLE_CALENDAR_EVENTS_OAUTH_CLIENT_SECRET: "synthetic",
      ORZELL_GOOGLE_CALENDAR_EVENTS_OAUTH_REDIRECT_URI:
        "https://api.example.test/connectors/oauth/google_calendar_events/callback",
      ORZELL_CONNECTOR_KEYS: JSON.stringify({
        primary: Buffer.alloc(32, 1).toString("base64url"),
      }),
      ORZELL_CONNECTOR_ACTIVE_KEY: "primary",
    });
    expect(config?.scopes).toEqual([
      "https://www.googleapis.com/auth/calendar.events.owned",
    ]);
    expect(oauthAllowedForBusiness("GOOGLE_CALENDAR_EVENTS", "tenant")).toBe(
      true,
    );
    expect(oauthAllowedForBusiness("GOOGLE_CALENDAR_EVENTS", "other")).toBe(
      false,
    );
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_EVENTS_PILOT_CALENDAR_ID", "primary");
    expect(oauthAllowedForBusiness("GOOGLE_CALENDAR_EVENTS", "tenant")).toBe(
      false,
    );
    expect(oauthAllowedForBusiness("GOOGLE_CALENDAR", "other")).toBe(true);
  });

  it("refuses changed time, invalid scope and ambiguous preflight before any external write", async () => {
    const f = fixture();
    const approval = await f.approval();
    f.findFirst.mockResolvedValueOnce({
      ...appointment,
      startsAt: new Date("2099-01-01T10:01:00Z"),
    });
    await expect(f.service.create(user, "tenant", approval)).rejects.toThrow(
      "Appointment changed",
    );
    await expect(f.service.create(user, "other", approval)).rejects.toThrow(
      "unavailable",
    );
    expect(f.transport).not.toHaveBeenCalled();
    f.transport.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(f.service.create(user, "tenant", approval)).rejects.toThrow(
      "unavailable",
    );
    expect(f.transport).toHaveBeenCalledOnce();
    expect(f.record).not.toHaveBeenCalled();
  });

  it("creates an approved privacy-preserving time block, then verifies the same deterministic event", async () => {
    const f = fixture();
    const approval = await f.approval();
    let posted: Record<string, unknown>;
    f.transport.mockResolvedValueOnce(new Response(null, { status: 404 }));
    f.transport.mockImplementationOnce(async (url, options) => {
      expect(String(url)).toContain(
        "/" + encodeURIComponent(pilotId) + "/events?sendUpdates=none",
      );
      expect(options?.method).toBe("POST");
      posted = JSON.parse(String(options?.body));
      expect(posted).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{64}$/),
        summary: "ORZELL",
        visibility: "private",
        transparency: "opaque",
        start: { dateTime: appointment.startsAt.toISOString() },
        end: { dateTime: appointment.endsAt.toISOString() },
        reminders: { useDefault: false, overrides: [] },
        extendedProperties: {
          private: { orzellBooking: expect.stringMatching(/^[0-9a-f]{64}$/) },
        },
      });
      return Response.json({ ...posted, status: "confirmed" });
    });
    f.transport.mockImplementationOnce(async (url) => {
      expect(String(url)).toContain("/events/" + String(posted.id));
      return Response.json({ ...posted, status: "confirmed" });
    });
    const receipt = {
      businessId: "tenant",
      appointmentId: "appointment",
      state: "VERIFIED",
    };
    await expect(f.service.create(user, "tenant", approval)).resolves.toEqual(
      receipt,
    );
    await expect(f.service.create(user, "tenant", approval)).resolves.toEqual(
      receipt,
    );
    expect(f.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: "appointment",
          status: "CONFIRMED",
          businessId: "tenant",
        }),
        select: { id: true, startsAt: true, endsAt: true },
      }),
    );
    expect(f.record).toHaveBeenCalledOnce();
    expect(f.getAccessToken).toHaveBeenCalledWith(
      user,
      "tenant",
      "GOOGLE_CALENDAR_EVENTS",
    );
    expect(f.transport).toHaveBeenCalledTimes(3);
  });
});

describe("Google Calendar reconciliation", () => {
  const digest = (kind: string) =>
    createHash("sha256")
      .update(JSON.stringify([kind, "tenant", appointment.id]))
      .digest("hex");
  const event = {
    id: digest("ORZELL_GOOGLE_CALENDAR_APPOINTMENT_V1"),
    etag: '"version1"',
    status: "confirmed",
    summary: "ORZELL",
    visibility: "private",
    transparency: "opaque",
    organizer: { email: pilotId, self: true },
    start: { dateTime: "2099-01-01T08:00:00Z" },
    end: { dateTime: "2099-01-01T08:30:00Z" },
    extendedProperties: {
      private: { orzellBooking: digest("ORZELL_GOOGLE_CALENDAR_MARKER_V1") },
    },
  };

  async function reconcileFixture(status: "CONFIRMED" | "CANCELLED") {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_RECONCILE_ENABLED", "true");
    f.findMany.mockResolvedValue([{ ...appointment, status }]);
    f.findFirst.mockResolvedValue({ ...appointment, status });
    const [item] = (await f.service.reconciliationCandidates(user, "tenant"))
      .items;
    return {
      ...f,
      approval: {
        appointmentId: appointment.id,
        fingerprint: item!.fingerprint,
        approved: true as const,
      },
    };
  }

  it("updates only the times on the verified owned event using an If-Match precondition", async () => {
    const f = await reconcileFixture("CONFIRMED");
    f.transport.mockResolvedValueOnce(Response.json(event));
    f.transport.mockImplementationOnce(async (url, options) => {
      expect(String(url)).toContain("/events/" + event.id);
      expect(new URL(String(url)).searchParams.get("sendUpdates")).toBe("none");
      expect(options).toMatchObject({
        method: "PATCH",
        headers: { "if-match": event.etag },
      });
      const body = JSON.parse(String(options?.body));
      expect(body).toEqual({
        start: { dateTime: appointment.startsAt.toISOString() },
        end: { dateTime: appointment.endsAt.toISOString() },
      });
      return Response.json({ ...event, ...body });
    });
    await expect(
      f.service.reconcile(user, "tenant", f.approval),
    ).resolves.toMatchObject({ state: "UPDATED" });
    expect(f.record).toHaveBeenCalledOnce();
  });

  it("cancels the verified event only after confirmed local cancellation and verifies the returned tombstone", async () => {
    const f = await reconcileFixture("CANCELLED");
    f.transport.mockResolvedValueOnce(Response.json(event));
    f.transport.mockImplementationOnce(async (url, options) => {
      expect(new URL(String(url)).searchParams.get("sendUpdates")).toBe("none");
      expect(options).toMatchObject({
        method: "PATCH",
        headers: { "if-match": event.etag },
        body: '{"status":"cancelled"}',
      });
      return Response.json({ id: event.id, status: "cancelled" });
    });
    await expect(
      f.service.reconcile(user, "tenant", f.approval),
    ).resolves.toMatchObject({ state: "CANCELLED" });
  });

  it("blocks reconciliation when disabled, when organizer mismatches, or when guests are present", async () => {
    const f = await reconcileFixture("CANCELLED");
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_RECONCILE_ENABLED", "false");
    await expect(
      f.service.reconcile(user, "tenant", f.approval),
    ).rejects.toThrow("unavailable");
    expect(f.transport).not.toHaveBeenCalled();
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_RECONCILE_ENABLED", "true");
    f.transport.mockResolvedValueOnce(
      Response.json({
        ...event,
        organizer: { ...event.organizer, self: false },
      }),
    );
    f.transport.mockResolvedValueOnce(
      Response.json({ ...event, attendees: [{ self: true }] }),
    );
    await expect(
      f.service.reconcile(user, "tenant", f.approval),
    ).rejects.toThrow("unavailable");
    await expect(
      f.service.reconcile(user, "tenant", f.approval),
    ).rejects.toThrow("unavailable");
    expect(f.transport).toHaveBeenCalledTimes(2);
    expect(f.record).not.toHaveBeenCalled();
  });

  it("fails closed on provider precondition failure with no second write", async () => {
    const f = await reconcileFixture("CONFIRMED");
    f.transport.mockResolvedValueOnce(Response.json(event));
    f.transport.mockResolvedValueOnce(new Response(null, { status: 412 }));
    await expect(
      f.service.reconcile(user, "tenant", f.approval),
    ).rejects.toThrow("unavailable");
    expect(f.transport).toHaveBeenCalledTimes(2);
  });
});
