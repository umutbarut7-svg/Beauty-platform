import { afterEach, describe, expect, it, vi } from "vitest";
import { TikTokInboxService } from "./tiktok-inbox.service.js";

const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;
const videoUrl = "https://booking.example.test/approved.mp4";
const draft = {
  approved: true,
  videoUrl,
  idempotencyKey: "tiktok-inbox-01",
} as const;

function fixture() {
  vi.stubEnv("ORZELL_TIKTOK_INBOX_UPLOAD_ENABLED", "true");
  vi.stubEnv("ORZELL_TIKTOK_PILOT_BUSINESS_ID", "merchant");
  vi.stubEnv("ORZELL_TIKTOK_PILOT_OPEN_ID", "pilot-open-id");
  vi.stubEnv("ORZELL_TIKTOK_PILOT_VIDEO_URL", videoUrl);
  vi.stubEnv("ORZELL_PUBLIC_ORIGIN", "https://booking.example.test");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const reserve = vi.fn().mockResolvedValue({ id: "row", statusCode: null });
  const complete = vi.fn().mockResolvedValue(undefined);
  const service = new TikTokInboxService(
    { assertBusinessAccess: vi.fn() } as never,
    { getAccessToken: vi.fn().mockResolvedValue("tiktok-token") } as never,
    { reserve, complete } as never,
    { record: vi.fn() } as never,
  );
  return { service, fetcher, reserve, complete };
}

function creator(openId = "pilot-open-id") {
  return Response.json({
    error: { code: "ok" },
    data: { user: { open_id: openId, display_name: "Pilot Salon" } },
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("TikTok inbox video draft", () => {
  it("blocks unconfigured business, changed video and mismatched creator", async () => {
    const f = fixture();
    await expect(f.service.draft(user, "foreign")).rejects.toThrow(
      "unavailable",
    );
    await expect(
      f.service.upload(user, "merchant", {
        ...draft,
        videoUrl: "https://other.example/file.mp4",
      }),
    ).rejects.toThrow("approval");
    expect(f.fetcher).not.toHaveBeenCalled();
    f.fetcher.mockResolvedValueOnce(creator("other-user"));
    await expect(f.service.upload(user, "merchant", draft)).rejects.toThrow(
      "creator",
    );
    expect(f.fetcher).toHaveBeenCalledOnce();
    expect(f.reserve).not.toHaveBeenCalled();
  });

  it("initializes only inbox transfer and never repeats it for a known receipt", async () => {
    const f = fixture();
    f.fetcher
      .mockResolvedValueOnce(creator())
      .mockResolvedValueOnce(
        Response.json({
          error: { code: "ok" },
          data: { publish_id: "v_inbox_file~v2.123" },
        }),
      );
    const receipt = {
      businessId: "merchant",
      publishId: "v_inbox_file~v2.123",
      state: "INBOX_UPLOAD_ACCEPTED",
    };
    await expect(f.service.upload(user, "merchant", draft)).resolves.toEqual(
      receipt,
    );
    const [url, request] = f.fetcher.mock.calls[1]!;
    expect(String(url)).toBe(
      "https://open.tiktokapis.com/v2/post/publish/inbox/video/init/",
    );
    expect(JSON.parse(String(request?.body))).toEqual({
      source_info: { source: "PULL_FROM_URL", video_url: videoUrl },
    });
    expect(f.complete).toHaveBeenCalledWith("row", 201, receipt);

    f.fetcher.mockResolvedValueOnce(creator());
    f.reserve.mockResolvedValueOnce({ statusCode: 201, response: receipt });
    await expect(f.service.upload(user, "merchant", draft)).resolves.toEqual(
      receipt,
    );
    expect(f.fetcher).toHaveBeenCalledTimes(3);
  });
});
