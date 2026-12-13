import { describe, expect, it, vi } from "vitest";
import { ApiError } from "./mvp-client.js";
import { inboxConsent, readInbox } from "./whatsapp-inbox.js";

describe("WhatsApp inbox client", () => {
  it("reads consent without writing and begins verification only after explicit opt-in", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ status: "DISABLED" })
      .mockResolvedValueOnce({
        status: "PENDING",
        verificationText: "ORZELL abc123_DEF",
      })
      .mockResolvedValueOnce({ status: "DISABLED" });
    const route = "/customer/businesses/biz/connectors/whatsapp/inbox-consent";
    await expect(inboxConsent({ request }, "biz")).resolves.toEqual({
      status: "DISABLED",
    });
    expect(request).toHaveBeenLastCalledWith(route, "GET", undefined);
    await expect(inboxConsent({ request }, "biz", true)).resolves.toEqual({
      status: "PENDING",
      verificationText: "ORZELL abc123_DEF",
    });
    expect(request).toHaveBeenLastCalledWith(route, "PUT", { enabled: true });
    await expect(inboxConsent({ request }, "biz", false)).resolves.toEqual({
      status: "DISABLED",
    });
    expect(request).toHaveBeenLastCalledWith(route, "PUT", { enabled: false });
    request.mockResolvedValueOnce({
      status: "PENDING",
      verificationText: "ORZELL abc123_DEF",
    });
    await expect(inboxConsent({ request }, "biz")).rejects.toThrow(
      "doğrulanamadı",
    );
  });

  it("handles unavailable pilot scope and projects text messages without extra metadata", async () => {
    const item = {
      id: "msg",
      customerId: "customer",
      body: "Merhaba",
      receivedAt: "2026-12-13T12:00:00.000Z",
    };
    const request = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(404))
      .mockResolvedValueOnce({ items: [{ ...item, phone: "private" }] })
      .mockResolvedValueOnce({ items: [item, item] });
    await expect(readInbox({ request }, "biz")).resolves.toBeNull();
    await expect(readInbox({ request }, "biz")).resolves.toEqual([item]);
    expect(request).toHaveBeenLastCalledWith(
      "/businesses/biz/connectors/whatsapp/inbox",
      "GET",
      undefined,
    );
    await expect(readInbox({ request }, "biz")).rejects.toThrow(
      "doğrulanamadı",
    );
  });
});
