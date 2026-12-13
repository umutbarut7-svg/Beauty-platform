import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectorJson } from "./connector-http.js";
import { YouTubeService } from "./youtube.service.js";
import type { AuthenticatedUser } from "../auth/auth.types.js";

vi.mock("./connector-http.js", () => ({ connectorJson: vi.fn() }));

const provider = vi.mocked(connectorJson);
const owner: AuthenticatedUser = {
  id: "u",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
};
const channel = "UC" + "A".repeat(22);
const uploads = "UU" + "A".repeat(22);
const visible = "a".repeat(11);
const hidden = "b".repeat(11);
const foreign = "c".repeat(11);

function channelData() {
  return {
    items: [
      {
        id: channel,
        snippet: { title: "Owner channel" },
        contentDetails: { relatedPlaylists: { uploads } },
      },
    ],
  };
}

function fixture() {
  const permissions = {
    assertBusinessAccess: vi.fn().mockResolvedValue(undefined),
  };
  const connectors = {
    getAccessToken: vi.fn().mockResolvedValue("synthetic-token"),
  };
  const service = new YouTubeService(permissions as never, connectors as never);
  return { permissions, connectors, service };
}

beforeEach(() => {
  vi.stubEnv("ORZELL_YOUTUBE_SYNC_ENABLED", "true");
  provider.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("YouTube read-only inventory", () => {
  it("lists account-owned channels and preserves the business-scoped response", async () => {
    provider.mockResolvedValue({ ...channelData(), nextPageToken: "next" });
    const { service, permissions, connectors } = fixture();
    await expect(service.channels(owner, "business")).resolves.toEqual({
      businessId: "business",
      items: [{ id: channel, title: "Owner channel" }],
      nextPageToken: "next",
    });
    expect(permissions.assertBusinessAccess).toHaveBeenCalledWith(
      owner,
      "business",
      "growth:manage",
    );
    expect(connectors.getAccessToken).toHaveBeenCalledWith(
      owner,
      "business",
      "YOUTUBE",
    );
    const [url] = provider.mock.calls[0]!;
    expect(url.origin).toBe("https://www.googleapis.com");
    expect(url.pathname).toBe("/youtube/v3/channels");
    expect(url.searchParams.get("mine")).toBe("true");
  });

  it("verifies the owned uploads playlist and returns only matching public videos", async () => {
    provider
      .mockResolvedValueOnce(channelData())
      .mockResolvedValueOnce({
        items: [visible, hidden, foreign].map((videoId) => ({
          contentDetails: { videoId },
        })),
        nextPageToken: "next",
      })
      .mockResolvedValueOnce({
        items: [
          {
            id: hidden,
            snippet: { channelId: channel, title: "Private" },
            status: { privacyStatus: "private" },
          },
          {
            id: foreign,
            snippet: { channelId: "other", title: "Foreign" },
            status: { privacyStatus: "public" },
          },
          {
            id: visible,
            snippet: { channelId: channel, title: "Public" },
            status: { privacyStatus: "public" },
          },
        ],
      });
    const { service } = fixture();
    await expect(
      service.videos(owner, "business", channel, "cursor"),
    ).resolves.toEqual({
      businessId: "business",
      channelId: channel,
      items: [{ id: visible, title: "Public" }],
      nextPageToken: "next",
    });
    expect(provider.mock.calls[1]?.[0].searchParams.get("playlistId")).toBe(
      uploads,
    );
    expect(provider.mock.calls[1]?.[0].searchParams.get("pageToken")).toBe(
      "cursor",
    );
  });

  it("stops after ownership verification for a foreign channel", async () => {
    provider.mockResolvedValue(channelData());
    const { service } = fixture();
    await expect(
      service.videos(owner, "business", "UC" + "B".repeat(22)),
    ).rejects.toThrow("channel unavailable");
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it("makes no provider request without tenant authorization or pilot enablement", async () => {
    const { service, permissions, connectors } = fixture();
    permissions.assertBusinessAccess.mockRejectedValueOnce(new Error("Denied"));
    await expect(service.channels(owner, "business")).rejects.toThrow("Denied");
    vi.stubEnv("ORZELL_YOUTUBE_SYNC_ENABLED", "false");
    await expect(service.channels(owner, "business")).rejects.toThrow(
      "inventory unavailable",
    );
    expect(connectors.getAccessToken).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
  });
});
