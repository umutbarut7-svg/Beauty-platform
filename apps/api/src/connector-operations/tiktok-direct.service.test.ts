import { createHash } from "node:crypto";
import { tiktokDirect } from "@beauty-platform/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TikTokDirectService } from "./tiktok-direct.service.js";

const user = {
  id: "owner",
  email: "owner@example.test",
  role: "BUSINESS_OWNER",
} as const;
const media = "https://booking.example.test/creator-assets/approved.mp4";
const key = "direct-tiktok-01";
const receipt = { publishId: "v_pub_url~v2.123", creatorId: "creator-open-id" };

function fixture() {
  vi.stubEnv("ORZELL_TIKTOK_DIRECT_AUDITED_APP_ENABLED", "true");
  vi.stubEnv(
    "ORZELL_TIKTOK_DIRECT_APPROVED_PREFIX",
    "https://booking.example.test/creator-assets/",
  );
  vi.stubEnv(
    "ORZELL_TIKTOK_DIRECT_MEDIA",
    JSON.stringify({
      merchant: {
        openId: receipt.creatorId,
        videoUrl: media,
        durationSeconds: 30,
      },
    }),
  );
  vi.stubEnv("ORZELL_PUBLIC_ORIGIN", "https://booking.example.test");
  const creator = {
    creator_nickname: "Pilot Creator",
    privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"],
    comment_disabled: false,
    duet_disabled: true,
    stitch_disabled: true,
    max_video_post_duration_sec: 60,
  };
  const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
    const url = new URL(String(input));
    let data: unknown;
    if (url.pathname === "/v2/user/info/")
      data = { user: { open_id: receipt.creatorId } };
    else if (url.pathname === "/v2/post/publish/creator_info/query/")
      data = creator;
    else if (url.pathname === "/v2/post/publish/video/init/")
      data = { publish_id: receipt.publishId };
    else if (url.pathname === "/v2/post/publish/status/fetch/")
      data = { status: "PUBLISH_COMPLETE" };
    else throw new Error("Unexpected endpoint");
    return Response.json({ error: { code: "ok" }, data });
  });
  vi.stubGlobal("fetch", fetcher);
  const getAccessToken = vi.fn().mockResolvedValue("direct-token");
  const reserve = vi.fn().mockResolvedValue({ id: "row", statusCode: null });
  const complete = vi.fn();
  const findUnique = vi.fn().mockResolvedValue({
    expiresAt: new Date(Date.now() + 60_000),
    statusCode: 202,
    response: receipt,
  });
  const service = new TikTokDirectService(
    { assertBusinessAccess: vi.fn() } as never,
    { getAccessToken } as never,
    { reserve, complete } as never,
    { record: vi.fn() } as never,
    { idempotencyRecord: { findUnique } } as never,
  );
  return {
    service,
    fetcher,
    creator,
    reserve,
    complete,
    findUnique,
    getAccessToken,
  };
}

const dispatches = (fetcher: ReturnType<typeof fixture>["fetcher"]) =>
  fetcher.mock.calls.filter(([url]) => String(url).endsWith("/video/init/"));

async function draftInput(f: ReturnType<typeof fixture>) {
  const draft = await f.service.draft(user, "merchant");
  return {
    ...tiktokDirect.initialOptions,
    reviewId: draft.reviewId,
    idempotencyKey: key,
    title: "Video #creator",
    privacy: "PUBLIC_TO_EVERYONE",
    acceptedDeclaration: true,
    approved: true,
  } as const;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("TikTok Direct Post", () => {
  it("blocks nonpilot accounts and disables the operation without audited-app flag", async () => {
    const f = fixture();
    await expect(f.service.draft(user, "foreign")).rejects.toThrow(
      "unavailable",
    );
    vi.stubEnv("ORZELL_TIKTOK_DIRECT_AUDITED_APP_ENABLED", "false");
    await expect(f.service.draft(user, "merchant")).rejects.toThrow(
      "unavailable",
    );
    expect(f.getAccessToken).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
  });

  it("validates provider restrictions, approvals and account changes before dispatch", async () => {
    const f = fixture();
    const input = await draftInput(f);
    await expect(
      f.service.publish(user, "merchant", { ...input, allowDuet: true }),
    ).rejects.toThrow("review");
    await expect(
      f.service.publish(user, "merchant", {
        ...input,
        privacy: "SELF_ONLY",
        commercial: true,
        brandedContent: true,
      }),
    ).rejects.toThrow("review");
    await expect(
      f.service.publish(user, "merchant", {
        ...input,
        acceptedDeclaration: false,
      }),
    ).rejects.toThrow("review");
    f.creator.privacy_level_options = ["SELF_ONLY"];
    await expect(f.service.publish(user, "merchant", input)).rejects.toThrow(
      "changed",
    );
    f.creator.max_video_post_duration_sec = 15;
    await expect(f.service.draft(user, "merchant")).rejects.toThrow("duration");
    expect(f.reserve).not.toHaveBeenCalled();
    expect(dispatches(f.fetcher)).toHaveLength(0);
  });

  it("dispatches exact reviewed content once and checks publication status with scoped receipt", async () => {
    const f = fixture();
    const input = {
      ...(await draftInput(f)),
      allowComment: true,
      commercial: true,
      brandedContent: true,
    };
    await expect(f.service.publish(user, "merchant", input)).resolves.toEqual({
      businessId: "merchant",
      status: "REQUESTED",
    });
    expect(f.getAccessToken).toHaveBeenCalledWith(
      user,
      "merchant",
      "TIKTOK_DIRECT",
    );
    expect(dispatches(f.fetcher)).toHaveLength(1);
    const [url, request] = dispatches(f.fetcher)[0]!;
    expect(String(url)).toBe(
      "https://open.tiktokapis.com/v2/post/publish/video/init/",
    );
    expect(JSON.parse(String(request?.body))).toEqual({
      post_info: {
        title: input.title,
        privacy_level: input.privacy,
        disable_comment: false,
        disable_duet: true,
        disable_stitch: true,
        brand_organic_toggle: false,
        brand_content_toggle: true,
        is_aigc: false,
      },
      source_info: { source: "PULL_FROM_URL", video_url: media },
    });
    expect(f.complete).toHaveBeenCalledWith("row", 202, receipt);
    f.reserve.mockResolvedValueOnce({ statusCode: 202, response: receipt });
    await f.service.publish(user, "merchant", input);
    expect(dispatches(f.fetcher)).toHaveLength(1);
    await expect(f.service.status(user, "merchant", key)).resolves.toEqual({
      businessId: "merchant",
      status: "PUBLISH_COMPLETE",
    });
    expect(f.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          businessId_actorId_operation_keyHash: {
            businessId: "merchant",
            actorId: user.id,
            operation: "TIKTOK_DIRECT_POST_V1",
            keyHash: createHash("sha256").update(key).digest("hex"),
          },
        },
      }),
    );
    f.findUnique.mockResolvedValueOnce(null);
    await expect(
      f.service.status({ ...user, id: "foreign" }, "merchant", key),
    ).rejects.toThrow("receipt");
  });
});
