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
  vi.stubEnv("ORZELL_YOUTUBE_AUDITED_PROJECT_ENABLED", "false");
  vi.stubEnv("ORZELL_YOUTUBE_AUDITED_PILOT_CHANNEL_ID", channelId);
  const findUnique = vi.fn();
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
    { idempotencyRecord: { findUnique } } as never,
  );
  return { service, fetcher, reserve, complete, token, findUnique };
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

describe("audited YouTube upload and verification", () => {
  it("blocks audited visibility without both project flag and exact creator channel", async () => {
    const f = fixture();
    const approved = { ...draft, privacy: "public" } as const;
    await expect(f.service.publish(user, "merchant", approved)).rejects.toThrow(
      "visibility",
    );
    vi.stubEnv("ORZELL_YOUTUBE_AUDITED_PROJECT_ENABLED", "true");
    vi.stubEnv(
      "ORZELL_YOUTUBE_AUDITED_PILOT_CHANNEL_ID",
      "UC0000000000000000000000",
    );
    await expect(f.service.publish(user, "merchant", approved)).rejects.toThrow(
      "visibility",
    );
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { privacy: "public", observed: "public", expected: "UPLOAD_ACCEPTED" },
    {
      privacy: "unlisted",
      observed: "private",
      expected: "VISIBILITY_CHANGED",
    },
  ] as const)(
    "sends exact approved $privacy and reports $expected",
    async ({ privacy, observed, expected }) => {
      const f = fixture();
      vi.stubEnv("ORZELL_YOUTUBE_AUDITED_PROJECT_ENABLED", "true");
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
            status: { privacyStatus: observed },
          }),
        );
      await expect(
        f.service.publish(user, "merchant", { ...draft, privacy }),
      ).resolves.toEqual({
        businessId: "merchant",
        channelId,
        state: expected,
        privacy,
        videoId: "abcdefghijk",
      });
      expect(
        JSON.parse(String(f.fetcher.mock.calls[2]?.[1]?.body)).status,
      ).toEqual({ privacyStatus: privacy });
      expect(JSON.parse(f.reserve.mock.calls[0]?.[2])).toMatchObject({
        privacy,
      });
    },
  );

  it("uses actor-scoped stored receipt and confirms publication only when video and visibility match", async () => {
    const f = fixture();
    f.findUnique.mockResolvedValue({
      expiresAt: new Date(Date.now() + 60_000),
      statusCode: 201,
      response: {
        businessId: "merchant",
        channelId,
        state: "UPLOAD_ACCEPTED",
        privacy: "public",
        videoId: "abcdefghijk",
      },
    });
    const state = (
      uploadStatus: string,
      processingStatus: string,
      privacyStatus = "public",
      id = "abcdefghijk",
    ) =>
      Response.json({
        items: [
          {
            id,
            snippet: { channelId },
            status: { privacyStatus, uploadStatus },
            processingDetails: { processingStatus },
          },
        ],
      });
    f.fetcher
      .mockResolvedValueOnce(state("uploaded", "processing"))
      .mockResolvedValueOnce(state("processed", "succeeded", "private"))
      .mockResolvedValueOnce(
        state("processed", "succeeded", "public", "otherVideoX"),
      )
      .mockResolvedValueOnce(state("processed", "succeeded"));
    const verify = () =>
      f.service.uploadStatus(user, "merchant", draft.idempotencyKey);
    await expect(verify()).resolves.toMatchObject({ state: "PROCESSING" });
    await expect(verify()).resolves.toMatchObject({
      state: "VISIBILITY_CHANGED",
    });
    await expect(verify()).rejects.toThrow("unavailable");
    await expect(verify()).resolves.toMatchObject({ state: "PUBLISHED" });
    expect(f.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId_actorId_operation_keyHash: expect.objectContaining({
            businessId: "merchant",
            actorId: user.id,
          }),
        },
      }),
    );
    f.findUnique.mockResolvedValueOnce(null);
    await expect(
      f.service.uploadStatus(
        { ...user, id: "other" },
        "merchant",
        draft.idempotencyKey,
      ),
    ).rejects.toThrow("receipt");
    expect(f.fetcher).toHaveBeenCalledTimes(4);
  });
});
