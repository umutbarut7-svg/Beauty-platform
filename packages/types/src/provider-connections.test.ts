import { describe, expect, it, vi } from "vitest";
import {
  authorizeGoogleConnection,
  authorizeProviderConnection,
  readProviderConnection,
  readYoutubeInventory,
  publishApprovedMetaPost,
  readGoogleLocations,
  publishApprovedGooglePost,
} from "./provider-connections.js";

describe("provider connection client", () => {
  it("allows only the Google OAuth authorization origin and path", async () => {
    const request = vi.fn();
    for (const authorizationUrl of [
      "https://accounts.google.com.example.test/o/oauth2/v2/auth",
      "https://accounts.google.com/other",
      "https://accounts.google.com/o/oauth2/v2/auth#other",
    ]) {
      request.mockResolvedValueOnce({ authorizationUrl });
      await expect(authorizeGoogleConnection({ request }, "b")).rejects.toThrow(
        "origin",
      );
    }
    const url = "https://accounts.google.com/o/oauth2/v2/auth?state=opaque";
    request.mockResolvedValueOnce({ authorizationUrl: url });
    await expect(authorizeGoogleConnection({ request }, "b")).resolves.toBe(
      url,
    );
  });

  it("rejects a location response outside the selected tenant and provider account", async () => {
    const request = vi.fn().mockResolvedValue({
      businessId: "b",
      accountId: "other",
      items: [],
      nextPageToken: null,
    });
    await expect(readGoogleLocations({ request }, "b", "123")).rejects.toThrow(
      "inventory",
    );
    expect(request).toHaveBeenCalledWith(
      "/businesses/b/connectors/google/locations?accountId=123",
    );
  });
  it("sends a scoped approved draft and distinguishes a processing receipt", async () => {
    const draft = {
      accountId: "123",
      locationId: "456",
      serviceId: "s",
      summary: "Yeni bakım",
    };
    const request = vi.fn().mockResolvedValue({
      businessId: "b",
      accountId: "123",
      locationId: "456",
      postId: "789",
      state: "PROCESSING",
    });
    await expect(
      publishApprovedGooglePost({ request }, "b", draft, "pilot-key-123"),
    ).resolves.toBe("PROCESSING");
    expect(request).toHaveBeenCalledWith(
      "/businesses/b/connectors/google/publish",
      "POST",
      {
        ...draft,
        approved: true,
        idempotencyKey: "pilot-key-123",
      },
    );
    request.mockResolvedValueOnce({
      businessId: "other",
      accountId: "123",
      locationId: "456",
      postId: "789",
      state: "LIVE",
    });
    await expect(
      publishApprovedGooglePost({ request }, "b", draft, "pilot-key-123"),
    ).rejects.toThrow("receipt");
  });
  it("keeps Meta authorization and publication scoped to the selected provider and page", async () => {
    const request = vi.fn();
    request.mockResolvedValueOnce({
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    });
    await expect(
      authorizeProviderConnection({ request }, "b", "META"),
    ).rejects.toThrow("origin");
    request.mockResolvedValueOnce({
      authorizationUrl:
        "https://www.facebook.com/v24.0/dialog/oauth?state=opaque",
    });
    await expect(
      authorizeProviderConnection({ request }, "b", "META"),
    ).resolves.toContain("www.facebook.com");
    request.mockResolvedValueOnce({
      businessId: "b",
      pageId: "123",
      postId: "456_789",
    });
    await expect(
      publishApprovedMetaPost(
        { request },
        "b",
        "123",
        { serviceId: "svc", summary: "Bakım" },
        "draft-001",
      ),
    ).rejects.toThrow("receipt");
  });

  it("reads a single provider row and rejects a mismatched YouTube channel receipt", async () => {
    const request = vi.fn().mockResolvedValueOnce({
      businessId: "b",
      connections: [
        { provider: "GOOGLE", status: "CONNECTED" },
        { provider: "YOUTUBE", status: "DISCONNECTED" },
      ],
    });
    await expect(
      readProviderConnection({ request }, "b", "YOUTUBE"),
    ).resolves.toBe("DISCONNECTED");
    request.mockResolvedValueOnce({
      businessId: "b",
      channelId: "other",
      items: [],
      nextPageToken: null,
    });
    await expect(
      readYoutubeInventory({ request }, "b", "UC" + "a".repeat(22)),
    ).rejects.toThrow("inventory");
  });
});
