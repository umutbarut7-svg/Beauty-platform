import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleCalendarService } from "./google-calendar.service.js";
import {
  authorizationUrl,
  oauthConfig,
  seal,
  unseal,
} from "../connectors/google-oauth.js";

const user = {
  id: "actor",
  email: "synthetic@example.test",
  role: "BUSINESS_OWNER" as const,
  sessionId: "session",
};
const scope = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("dedicated Google Calendar connector", () => {
  it("uses a narrow scope and rejects token ciphertext under a different Google provider", () => {
    const key = Buffer.alloc(32, 1).toString("base64url");
    const config = oauthConfig("GOOGLE_CALENDAR", {
      ORZELL_GOOGLE_CALENDAR_OAUTH_ENABLED: "true",
      ORZELL_GOOGLE_CALENDAR_OAUTH_CLIENT_ID:
        "synthetic.apps.googleusercontent.com",
      ORZELL_GOOGLE_CALENDAR_OAUTH_CLIENT_SECRET: "synthetic-secret",
      ORZELL_GOOGLE_CALENDAR_OAUTH_REDIRECT_URI:
        "https://api.example.test/connectors/oauth/google_calendar/callback",
      ORZELL_CONNECTOR_KEYS: JSON.stringify({ primary: key }),
      ORZELL_CONNECTOR_ACTIVE_KEY: "primary",
    });
    expect(config?.scopes).toEqual([scope]);
    if (!config) throw new Error("Expected Calendar OAuth config");
    expect(
      new URL(authorizationUrl(config, "state", "verifier")).searchParams.get(
        "scope",
      ),
    ).toBe(scope);
    const ciphertext = seal(config, "tenant", "access", "synthetic-token");
    expect(unseal(config, "tenant", "access", ciphertext)).toBe(
      "synthetic-token",
    );
    expect(() =>
      unseal({ ...config, provider: "GOOGLE" }, "tenant", "access", ciphertext),
    ).toThrow();
  });

  it("checks tenant permission and pilot flag before resolving a token", async () => {
    const assertBusinessAccess = vi.fn().mockResolvedValue(undefined);
    const getAccessToken = vi.fn();
    const transport = vi.fn();
    vi.stubGlobal("fetch", transport);
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_SYNC_ENABLED", "false");
    const service = new GoogleCalendarService(
      { assertBusinessAccess } as never,
      { getAccessToken } as never,
    );
    await expect(service.calendars(user, "tenant")).rejects.toThrow(
      "unavailable",
    );
    expect(assertBusinessAccess).toHaveBeenCalledWith(
      user,
      "tenant",
      "settings:update",
    );
    expect(getAccessToken).not.toHaveBeenCalled();
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_SYNC_ENABLED", "true");
    assertBusinessAccess.mockRejectedValueOnce(new Error("tenant denied"));
    await expect(service.calendars(user, "other")).rejects.toThrow(
      "tenant denied",
    );
    expect(transport).not.toHaveBeenCalled();
  });

  it("uses a bounded fixed read endpoint and omits the external calendar ID", async () => {
    vi.stubEnv("ORZELL_GOOGLE_CALENDAR_SYNC_ENABLED", "true");
    const assertBusinessAccess = vi.fn().mockResolvedValue(undefined);
    const getAccessToken = vi.fn().mockResolvedValue("synthetic-token");
    const transport = vi.fn().mockResolvedValue(
      Response.json({
        items: [
          {
            id: "calendar-owner@example.test",
            summary: "Salon takvimi",
            primary: true,
            description: "private",
          },
        ],
        nextPageToken: "next",
      }),
    );
    vi.stubGlobal("fetch", transport);
    const service = new GoogleCalendarService(
      { assertBusinessAccess } as never,
      { getAccessToken } as never,
    );
    const result = await service.calendars(user, "tenant", "previous");
    expect(result).toEqual({
      businessId: "tenant",
      items: [
        {
          id: expect.stringMatching(/^[a-f0-9]{64}$/),
          summary: "Salon takvimi",
          primary: true,
        },
      ],
      nextPageToken: "next",
    });
    expect(getAccessToken).toHaveBeenCalledWith(
      user,
      "tenant",
      "GOOGLE_CALENDAR",
    );
    const [url, options] = transport.mock.calls[0] as [URL, RequestInit];
    expect(url.origin + url.pathname).toBe(
      "https://www.googleapis.com/calendar/v3/users/me/calendarList",
    );
    expect(url.searchParams.get("pageToken")).toBe("previous");
    expect(options.method).toBe("GET");
  });
});
