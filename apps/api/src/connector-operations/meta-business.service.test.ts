import { afterEach, describe, expect, it, vi } from "vitest";
import { MetaBusinessOperations } from "./meta-business.service.js";

const user = {
  id: "owner",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
} as const;
const draft = {
  pageId: "123",
  serviceId: "service",
  summary: "Randevu seçeneklerini inceleyin.",
  approved: true,
  idempotencyKey: "page-post-123",
};

function fixture() {
  vi.stubEnv("ORZELL_META_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_META_PUBLISH_ENABLED", "true");
  vi.stubEnv("ORZELL_META_INSTAGRAM_DISCOVERY_ENABLED", "true");
  vi.stubEnv("ORZELL_META_GRAPH_VERSION", "v24.0");
  vi.stubEnv("ORZELL_PUBLIC_ORIGIN", "https://booking.example.test");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const access = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("user-token");
  const reserve = vi
    .fn()
    .mockResolvedValue({ id: "reservation", statusCode: null, response: null });
  const complete = vi.fn().mockResolvedValue(undefined);
  const service = new MetaBusinessOperations(
    { assertBusinessAccess: access } as never,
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
  return { service, fetcher, access, token, reserve, complete };
}

const page = {
  id: "123",
  name: "Salon",
  tasks: ["CREATE_CONTENT"],
  instagram_business_account: { id: "456" },
  access_token: "page-token",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Meta Page connector", () => {
  it("projects only page inventory and ignores provider cursor URLs", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        data: [page],
        paging: {
          next: "https://foreign.example/?access_token=provider-secret",
          cursors: { after: "next" },
        },
      }),
    );
    await expect(f.service.pages(user, "merchant", "current")).resolves.toEqual(
      {
        businessId: "merchant",
        items: [
          { id: "123", name: "Salon", canPublish: true, instagramId: "456" },
        ],
        nextCursor: "next",
      },
    );
    expect(f.token).toHaveBeenCalledWith(user, "merchant", "META");
    expect(String(f.fetcher.mock.calls[0]?.[0])).not.toContain("access_token");
    f.access.mockRejectedValueOnce(new Error("denied"));
    await expect(f.service.pages(user, "foreign")).rejects.toThrow("denied");
    expect(f.fetcher).toHaveBeenCalledOnce();
  });

  it("requires explicit approval and a fresh Page task before dispatching", async () => {
    const f = fixture();
    await expect(
      f.service.publish(user, "merchant", { ...draft, approved: false }),
    ).rejects.toThrow("approval");
    expect(f.fetcher).not.toHaveBeenCalled();

    f.fetcher.mockResolvedValueOnce(
      Response.json({ data: [{ ...page, tasks: ["ANALYZE"] }] }),
    );
    await expect(f.service.publish(user, "merchant", draft)).rejects.toThrow(
      "permission",
    );
    expect(f.fetcher).toHaveBeenCalledOnce();
    expect(f.complete).not.toHaveBeenCalled();
  });

  it("uses the verified Page token and validates the scoped receipt without replay", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [page] }));
    f.fetcher.mockResolvedValueOnce(Response.json({ id: "123_789" }));
    const receipt = {
      businessId: "merchant",
      pageId: "123",
      postId: "123_789",
    };
    await expect(f.service.publish(user, "merchant", draft)).resolves.toEqual(
      receipt,
    );
    const [url, request] = f.fetcher.mock.calls[1]!;
    expect(String(url)).toBe("https://graph.facebook.com/v24.0/123/feed");
    expect(request?.headers).toMatchObject({
      authorization: "Bearer page-token",
    });
    expect(request?.redirect).toBe("error");
    expect(f.complete).toHaveBeenCalledWith("reservation", 201, receipt);

    f.reserve.mockResolvedValueOnce({ statusCode: 201, response: receipt });
    await expect(f.service.publish(user, "merchant", draft)).resolves.toEqual(
      receipt,
    );
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("Instagram publication pilot", () => {
  const imageUrl = "https://booking.example.test/approved-image.jpg";
  const input = {
    ...draft,
    instagramId: "456",
    imageUrl,
    idempotencyKey: "instagram-image-123",
  };
  function pilot() {
    const f = fixture();
    vi.stubEnv("ORZELL_META_INSTAGRAM_PUBLISH_ENABLED", "true");
    vi.stubEnv("ORZELL_INSTAGRAM_PILOT_BUSINESS_ID", "merchant");
    vi.stubEnv("ORZELL_INSTAGRAM_PILOT_IMAGE_URL", imageUrl);
    return f;
  }

  it("rejects unapproved tenant and changed assets before any provider request", async () => {
    const f = pilot();
    await expect(f.service.instagramDraft(user, "foreign")).rejects.toThrow(
      "unavailable",
    );
    await expect(
      f.service.publishInstagram(user, "merchant", {
        ...input,
        imageUrl: "https://foreign.example/image.jpg",
      }),
    ).rejects.toThrow("approval");
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.reserve).not.toHaveBeenCalled();
  });

  it("rejects a professional account outside the verified Facebook Page", async () => {
    const f = pilot();
    f.fetcher.mockResolvedValueOnce(Response.json({ data: [page] }));
    await expect(
      f.service.publishInstagram(user, "merchant", {
        ...input,
        instagramId: "999",
      }),
    ).rejects.toThrow("target");
    expect(f.fetcher).toHaveBeenCalledOnce();
    expect(f.reserve).not.toHaveBeenCalled();
  });

  it("resumes a processing container without duplication and records a final scoped receipt", async () => {
    const f = pilot();
    f.fetcher
      .mockResolvedValueOnce(Response.json({ data: [page] }))
      .mockResolvedValueOnce(Response.json({ id: "101" }))
      .mockResolvedValueOnce(
        Response.json({ id: "101", status_code: "IN_PROGRESS" }),
      );
    const scope = {
      businessId: "merchant",
      pageId: "123",
      instagramId: "456",
    };
    await expect(
      f.service.publishInstagram(user, "merchant", input),
    ).resolves.toEqual({ ...scope, state: "PROCESSING" });
    expect(f.complete).toHaveBeenCalledOnce();
    expect(f.complete).toHaveBeenCalledWith("reservation", 202, {
      creationId: "101",
    });

    f.reserve.mockResolvedValueOnce({
      id: "existing",
      statusCode: 202,
      response: { creationId: "101" },
    });
    f.fetcher
      .mockResolvedValueOnce(Response.json({ data: [page] }))
      .mockResolvedValueOnce(
        Response.json({ id: "101", status_code: "FINISHED" }),
      )
      .mockResolvedValueOnce(Response.json({ id: "202" }));
    const receipt = { ...scope, state: "PUBLISHED", postId: "202" };
    await expect(
      f.service.publishInstagram(user, "merchant", input),
    ).resolves.toEqual(receipt);
    expect(f.fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      expect.stringContaining("/me/accounts?"),
      "https://graph.facebook.com/v24.0/456/media",
      expect.stringContaining("/101?fields="),
      expect.stringContaining("/me/accounts?"),
      expect.stringContaining("/101?fields="),
      "https://graph.facebook.com/v24.0/456/media_publish",
    ]);
    expect(f.complete).toHaveBeenLastCalledWith("reservation", 201, receipt);
  });
});
