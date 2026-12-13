import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { YouTubePublishService } from "./youtube-publish.service.js";

const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;
const channelId = "UCabcdefghijklmnopqrstuv";
const videoUrl = "https://booking.example.test/approved.mp4";
const video = "synthetic video bytes";
const assetSha256 = createHash("sha256").update(video).digest("hex");
const draft = {
  approved: true,
  channelId,
  videoUrl,
  assetSha256,
  serviceId: "service",
  title: "ORZELL pilot",
  summary: "Uygun randevular.",
  idempotencyKey: "youtube-draft-01",
} as const;

function fixture() {
  vi.stubEnv("ORZELL_YOUTUBE_PUBLISH_ENABLED", "true");
  vi.stubEnv("ORZELL_YOUTUBE_PILOT_BUSINESS_ID", "merchant");
  vi.stubEnv("ORZELL_YOUTUBE_PILOT_VIDEO_URL", videoUrl);
  vi.stubEnv("ORZELL_YOUTUBE_PILOT_VIDEO_SHA256", assetSha256);
  vi.stubEnv("ORZELL_YOUTUBE_PILOT_CATEGORY_ID", "26");
  vi.stubEnv("ORZELL_PUBLIC_ORIGIN", "https://booking.example.test");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const reserve = vi
    .fn()
    .mockResolvedValue({ id: "row", statusCode: null, response: null });
  const complete = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("youtube-token");
  const service = new YouTubePublishService(
    { assertBusinessAccess: vi.fn() } as never,
    { getAccessToken: token } as never,
    {
      resolve: vi
        .fn()
        .mockResolvedValue({ locations: [{}], professionals: [{}] }),
    } as never,
    { resolve: vi.fn() } as never,
    { reserve, complete } as never,
    { record: vi.fn() } as never,
  );
  return { service, fetcher, reserve, complete, token };
}

function asset(value = video) {
  return new Response(value, { headers: { "content-type": "video/mp4" } });
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("YouTube private upload", () => {
  it("denies a mismatched pilot asset and nonmatching channel before writes", async () => {
    const f = fixture();
    await expect(
      f.service.publish(user, "merchant", { ...draft, assetSha256: "wrong" }),
    ).rejects.toThrow("approval");
    expect(f.fetcher).not.toHaveBeenCalled();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        items: [{ id: channelId }, { id: "UC0000000000000000000000" }],
      }),
    );
    await expect(f.service.publish(user, "merchant", draft)).rejects.toThrow(
      "channel",
    );
    expect(f.reserve).not.toHaveBeenCalled();
    expect(f.fetcher).toHaveBeenCalledOnce();
  });

  it("fails closed for changed bytes or a foreign provider upload URL", async () => {
    const f = fixture();
    f.fetcher
      .mockResolvedValueOnce(Response.json({ items: [{ id: channelId }] }))
      .mockResolvedValueOnce(asset("different bytes"));
    await expect(f.service.publish(user, "merchant", draft)).rejects.toThrow(
      "unavailable",
    );
    expect(f.fetcher).toHaveBeenCalledTimes(2);
    f.fetcher
      .mockResolvedValueOnce(Response.json({ items: [{ id: channelId }] }))
      .mockResolvedValueOnce(asset())
      .mockResolvedValueOnce(
        new Response(null, {
          headers: { location: "https://foreign.example/upload?upload_id=bad" },
        }),
      );
    await expect(f.service.publish(user, "merchant", draft)).rejects.toThrow(
      "unavailable",
    );
    expect(f.fetcher).toHaveBeenCalledTimes(5);
    expect(f.complete).not.toHaveBeenCalled();
  });

  it("initiates private upload and returns an accepted scoped receipt without replay", async () => {
    const f = fixture();
    f.fetcher
      .mockResolvedValueOnce(Response.json({ items: [{ id: channelId }] }))
      .mockResolvedValueOnce(asset())
      .mockResolvedValueOnce(
        new Response(null, {
          headers: {
            location:
              "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&upload_id=pilot",
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          id: "abcdefghijk",
          snippet: { channelId },
          status: { privacyStatus: "private" },
        }),
      );
    const receipt = {
      businessId: "merchant",
      channelId,
      state: "PRIVATE_UPLOAD_ACCEPTED",
      videoId: "abcdefghijk",
    };
    await expect(f.service.publish(user, "merchant", draft)).resolves.toEqual(
      receipt,
    );
    expect(
      JSON.parse(String(f.fetcher.mock.calls[2]?.[1]?.body)),
    ).toMatchObject({
      status: { privacyStatus: "private" },
    });
    expect(f.fetcher.mock.calls[1]?.[1]?.headers).toBeUndefined();
    expect(f.fetcher.mock.calls[3]?.[1]?.method).toBe("PUT");
    expect(f.complete).toHaveBeenCalledWith("row", 201, receipt);

    f.fetcher.mockResolvedValueOnce(
      Response.json({ items: [{ id: channelId }] }),
    );
    f.reserve.mockResolvedValueOnce({ statusCode: 201, response: receipt });
    await expect(f.service.publish(user, "merchant", draft)).resolves.toEqual(
      receipt,
    );
    expect(f.fetcher).toHaveBeenCalledTimes(5);
  });
});
