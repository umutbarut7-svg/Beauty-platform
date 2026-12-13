import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedUser } from "../auth/auth.types.js";
import { connectorJson } from "./connector-http.js";
import { TikTokService } from "./tiktok.service.js";

vi.mock("./connector-http.js", () => ({ connectorJson: vi.fn() }));
const provider = vi.mocked(connectorJson);
const owner: AuthenticatedUser = {
  id: "u",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
};
const ok = (data: unknown) => ({ data, error: { code: "ok" } });

function fixture() {
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const connectors = {
    getAccessToken: vi.fn().mockResolvedValue("synthetic-token"),
  };
  const service = new TikTokService(permissions as never, connectors as never);
  return { permissions, connectors, service };
}

beforeEach(() => {
  vi.stubEnv("ORZELL_TIKTOK_SYNC_ENABLED", "true");
  provider.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("TikTok inventory", () => {
  it("projects only the display name from the authorized profile", async () => {
    provider.mockResolvedValue(
      ok({ user: { display_name: "Creator", open_id: "private" } }),
    );
    const { service, permissions, connectors } = fixture();
    await expect(service.profile(owner, "business")).resolves.toEqual({
      businessId: "business",
      profile: { displayName: "Creator" },
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      owner,
      "business",
      "growth:manage",
    );
    expect(connectors.getAccessToken).toHaveBeenCalledWith(
      owner,
      "business",
      "TIKTOK",
    );
    expect(provider.mock.calls[0]?.[0].href).toBe(
      "https://open.tiktokapis.com/v2/user/info/?fields=display_name",
    );
  });

  it("lists public video inventory with forward pagination and bounded projection", async () => {
    provider.mockResolvedValue(
      ok({
        videos: [{ id: "123", title: "", embed_link: "unrequested" }],
        cursor: 900,
        has_more: true,
      }),
    );
    const { service } = fixture();
    await expect(service.videos(owner, "business", "1000")).resolves.toEqual({
      businessId: "business",
      items: [{ id: "123", title: "TikTok videosu" }],
      nextPageToken: "900",
    });
    expect(provider.mock.calls[0]?.[0].pathname).toBe("/v2/video/list/");
    expect(provider.mock.calls[0]?.[2]).toEqual({
      max_count: 20,
      cursor: 1000,
    });
  });

  it("rejects malformed or repeating pagination and does not call a disabled provider", async () => {
    const { service } = fixture();
    await expect(
      service.videos(owner, "business", "not-a-cursor"),
    ).rejects.toThrow("Invalid TikTok cursor");
    vi.stubEnv("ORZELL_TIKTOK_SYNC_ENABLED", "false");
    await expect(service.videos(owner, "business", "1000")).rejects.toThrow(
      "inventory unavailable",
    );
    expect(provider).not.toHaveBeenCalled();
    vi.stubEnv("ORZELL_TIKTOK_SYNC_ENABLED", "true");
    provider.mockResolvedValue(
      ok({ videos: [], cursor: 1000, has_more: true }),
    );
    await expect(service.videos(owner, "business", "1000")).rejects.toThrow(
      "inventory unavailable",
    );
  });
});
