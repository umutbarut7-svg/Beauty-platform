import { describe, expect, it, vi } from "vitest";
import {
  authorizeGoogleConnection,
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
});
