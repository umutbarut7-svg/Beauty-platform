import { afterEach, describe, expect, it, vi } from "vitest";
import { WhatsAppBusinessService } from "./whatsapp-business.service.js";

const user = {
  id: "owner",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
} as const;

function fixture() {
  vi.stubEnv("ORZELL_WHATSAPP_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_WHATSAPP_PILOT_BUSINESS_ID", "pilot");
  vi.stubEnv("ORZELL_WHATSAPP_BUSINESS_ACCOUNT_ID", "101");
  vi.stubEnv("ORZELL_WHATSAPP_SYSTEM_TOKEN", "fixture-system-token");
  vi.stubEnv("ORZELL_META_GRAPH_VERSION", "v27.0");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const access = vi.fn().mockResolvedValue(undefined);
  const service = new WhatsAppBusinessService({
    assertBusinessAccess: access,
  } as never);
  return { fetcher, access, service };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("WhatsApp Business account lookup", () => {
  it("reads only the configured pilot account and projects verified metadata", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({ id: "101", name: "Pilot salon", analytics: "unneeded" }),
    );
    await expect(f.service.account(user, "pilot")).resolves.toEqual({
      businessId: "pilot",
      account: { id: "101", name: "Pilot salon" },
    });
    expect(f.access).toHaveBeenCalledWith(user, "pilot", "settings:update");
    const [url, request] = f.fetcher.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://graph.facebook.com/v27.0/101?fields=id%2Cname",
    );
    expect(request).toMatchObject({
      method: "GET",
      redirect: "error",
      headers: { authorization: "Bearer fixture-system-token" },
    });
    expect(String(url)).not.toContain("fixture-system-token");
  });

  it("rejects another tenant, a disabled gate, and a foreign receipt", async () => {
    const f = fixture();
    await expect(f.service.account(user, "foreign")).rejects.toThrow(
      "unavailable",
    );
    vi.stubEnv("ORZELL_WHATSAPP_SYNC_ENABLED", "false");
    await expect(f.service.account(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
    expect(f.fetcher).not.toHaveBeenCalled();

    vi.stubEnv("ORZELL_WHATSAPP_SYNC_ENABLED", "true");
    f.fetcher.mockResolvedValueOnce(
      Response.json({ id: "102", name: "Foreign" }),
    );
    await expect(f.service.account(user, "pilot")).rejects.toThrow(
      "unavailable",
    );
  });
});
