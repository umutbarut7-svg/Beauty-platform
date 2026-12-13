import { afterEach, describe, expect, it, vi } from "vitest";
import { GoogleBusinessOperations } from "./google-business.service.js";

const user = {
  id: "u1",
  role: "BUSINESS_OWNER",
  email: "owner@example.test",
} as const;
const input = {
  accountId: "100",
  locationId: "200",
  serviceId: "service",
  professionalId: "staff",
  summary: "Randevu seçeneklerini inceleyin.",
  approved: true,
  idempotencyKey: "localpost-01",
};

function fixture() {
  vi.stubEnv("ORZELL_GOOGLE_SYNC_ENABLED", "true");
  vi.stubEnv("ORZELL_GOOGLE_PUBLISH_ENABLED", "true");
  vi.stubEnv("ORZELL_PUBLIC_ORIGIN", "https://booking.example.test");
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const access = vi.fn().mockResolvedValue(undefined);
  const token = vi.fn().mockResolvedValue("private-access");
  const resolve = vi
    .fn()
    .mockResolvedValue({ locations: [{}], professionals: [{}] });
  const campaign = vi.fn().mockResolvedValue(undefined);
  const reserve = vi
    .fn()
    .mockResolvedValue({ id: "reservation", statusCode: null, response: null });
  const complete = vi.fn().mockResolvedValue(undefined);
  const audit = vi.fn().mockResolvedValue(undefined);
  const service = new GoogleBusinessOperations(
    { assertBusinessAccess: access } as never,
    { getAccessToken: token } as never,
    { resolve } as never,
    { resolve: campaign } as never,
    { reserve, complete } as never,
    { record: audit } as never,
  );
  return {
    service,
    fetcher,
    access,
    token,
    resolve,
    campaign,
    reserve,
    complete,
    audit,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
describe("Google Business Profile managed operations", () => {
  it("enforces tenant permission and projects only managed account metadata", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        accounts: [
          {
            name: "accounts/100",
            accountName: "Salon",
            privateField: "internal",
          },
        ],
        nextPageToken: "next",
      }),
    );
    await expect(
      f.service.accounts(user, "business", "cursor"),
    ).resolves.toEqual({
      businessId: "business",
      items: [{ id: "100", name: "Salon" }],
      nextPageToken: "next",
    });
    expect(f.access).toHaveBeenCalledWith(user, "business", "growth:manage");
    expect(f.token).toHaveBeenCalledWith(user, "business", "GOOGLE");
    const [url, request] = f.fetcher.mock.calls[0]!;
    expect(String(url)).toBe(
      "https://mybusinessaccountmanagement.googleapis.com/v1/accounts?pageSize=20&pageToken=cursor",
    );
    expect(request).toMatchObject({ method: "GET", redirect: "error" });
    f.access.mockRejectedValueOnce(new Error("permissions denied"));
    await expect(f.service.accounts(user, "other")).rejects.toThrow(
      "permissions denied",
    );
    expect(f.fetcher).toHaveBeenCalledOnce();
  });
  it("withholds external writes unless the pilot flag and approval are present", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_PUBLISH_ENABLED", "false");
    await expect(f.service.publish(user, "business", input)).rejects.toThrow(
      "unavailable",
    );
    vi.stubEnv("ORZELL_GOOGLE_PUBLISH_ENABLED", "true");
    await expect(
      f.service.publish(user, "business", { ...input, approved: false }),
    ).rejects.toThrow("approval");
    expect(f.token).not.toHaveBeenCalled();
    expect(f.fetcher).not.toHaveBeenCalled();
  });
  it("dispatches one confirmed post with verified location, booking URL and campaign scope", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_CAMPAIGN_LINKS_ENABLED", "true");
    const campaignReference = "A".repeat(43);
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        locations: [{ name: "locations/200", title: "Branch" }],
      }),
    );
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        name: "accounts/100/locations/200/localPosts/300",
        state: "PROCESSING",
      }),
    );
    const receipt = {
      businessId: "business",
      accountId: "100",
      locationId: "200",
      postId: "300",
      state: "PROCESSING",
    };
    await expect(
      f.service.publish(user, "business", { ...input, campaignReference }),
    ).resolves.toEqual(receipt);
    expect(f.campaign).toHaveBeenCalledWith(
      campaignReference,
      "business",
      "service",
    );
    const [url, request] = f.fetcher.mock.calls[1]!;
    expect(String(url)).toBe(
      "https://mybusiness.googleapis.com/v4/accounts/100/locations/200/localPosts",
    );
    expect(request?.method).toBe("POST");
    expect(JSON.parse(String(request?.body))).toMatchObject({
      summary: input.summary,
      callToAction: {
        actionType: "BOOK",
        url:
          "https://booking.example.test/discover/service?businessId=business&serviceId=service&professionalId=staff&campaign=" +
          campaignReference,
      },
    });
    expect(f.complete).toHaveBeenCalledWith("reservation", 201, receipt);
    f.reserve.mockResolvedValueOnce({ statusCode: 201, response: receipt });
    await expect(
      f.service.publish(user, "business", { ...input, campaignReference }),
    ).resolves.toEqual(receipt);
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });
  it("never marks a foreign or ambiguous provider result as confirmed", async () => {
    const f = fixture();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        locations: [{ name: "locations/200", title: "Branch" }],
      }),
    );
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        name: "accounts/999/locations/200/localPosts/300",
        state: "LIVE",
      }),
    );
    await expect(f.service.publish(user, "business", input)).rejects.toThrow(
      "unavailable",
    );
    expect(f.complete).not.toHaveBeenCalled();
    f.reserve.mockRejectedValueOnce(
      new Error("The original request has not completed"),
    );
    await expect(f.service.publish(user, "business", input)).rejects.toThrow(
      "not completed",
    );
    expect(f.fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("Google reviews", () => {
  const location = { locations: [{ name: "locations/200", title: "Branch" }] };
  const goodReview = {
    name: "accounts/100/locations/200/reviews/review-1",
    reviewId: "review-1",
    starRating: "FIVE",
    comment: "Thank you",
    reviewer: { displayName: "Private identity" },
  };

  it("returns only scoped review fields and generates a local reply draft using GETs", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_REVIEW_SYNC_ENABLED", "true");
    f.fetcher
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(
        Response.json({ reviews: [goodReview], nextPageToken: "next" }),
      )
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(Response.json(goodReview));
    await expect(
      f.service.reviews(user, "business", "100", "200"),
    ).resolves.toEqual({
      businessId: "business",
      accountId: "100",
      locationId: "200",
      items: [
        { id: "review-1", starRating: 5, comment: "Thank you", replied: false },
      ],
      nextPageToken: "next",
    });
    await expect(
      f.service.reviewReplyDraft(user, "business", "100", "200", "review-1"),
    ).resolves.toMatchObject({
      businessId: "business",
      accountId: "100",
      locationId: "200",
      reviewId: "review-1",
      state: "LOCAL_DRAFT",
    });
    expect(f.access).toHaveBeenCalledWith(user, "business", "growth:manage");
    expect(
      f.fetcher.mock.calls.every(([, request]) => request?.method === "GET"),
    ).toBe(true);
    expect(f.reserve).not.toHaveBeenCalled();
  });

  it("rejects disabled, foreign and previously answered draft requests", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_REVIEW_SYNC_ENABLED", "false");
    const draft = () =>
      f.service.reviewReplyDraft(user, "business", "100", "200", "review-1");
    await expect(draft()).rejects.toThrow("unavailable");
    expect(f.fetcher).not.toHaveBeenCalled();
    vi.stubEnv("ORZELL_GOOGLE_REVIEW_SYNC_ENABLED", "true");
    f.fetcher
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(
        Response.json({
          ...goodReview,
          name: "accounts/100/locations/999/reviews/review-1",
        }),
      )
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(
        Response.json({
          ...goodReview,
          reviewReply: { comment: "Existing reply" },
        }),
      );
    await expect(draft()).rejects.toThrow("unavailable");
    await expect(draft()).rejects.toThrow("already has a reply");
  });
});

describe("Google location photos", () => {
  const location = { locations: [{ name: "locations/200", title: "Branch" }] };
  const prefix = "accounts/100/locations/200/media/";
  it("projects only owned photo inventory without downloading media", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_MEDIA_SYNC_ENABLED", "true");
    f.fetcher
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(
        Response.json({
          mediaItems: [
            {
              name: prefix + "photo-1",
              mediaFormat: "PHOTO",
              locationAssociation: { category: "COVER" },
              sourceUrl: "https://asset.example.test/private",
            },
            {
              name: prefix + "photo-2",
              mediaFormat: "PHOTO",
              attribution: { profileName: "Private name" },
            },
            { name: prefix + "video-1", mediaFormat: "VIDEO" },
          ],
          nextPageToken: "next",
        }),
      );
    await expect(
      f.service.photos(user, "business", "100", "200", "cursor"),
    ).resolves.toEqual({
      businessId: "business",
      accountId: "100",
      locationId: "200",
      items: [{ id: "photo-1", category: "COVER" }],
      nextPageToken: "next",
    });
    expect(f.access).toHaveBeenCalledWith(user, "business", "growth:manage");
    expect(f.fetcher).toHaveBeenCalledTimes(2);
    const [url, request] = f.fetcher.mock.calls[1]!;
    expect(String(url)).toBe(
      "https://mybusiness.googleapis.com/v4/accounts/100/locations/200/media?pageSize=25&pageToken=cursor",
    );
    expect(request).toMatchObject({ method: "GET", redirect: "error" });
  });
  it("blocks disabled inventory and rejects a foreign media resource", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_MEDIA_SYNC_ENABLED", "false");
    const photos = () => f.service.photos(user, "business", "100", "200");
    await expect(photos()).rejects.toThrow("unavailable");
    expect(f.fetcher).not.toHaveBeenCalled();
    vi.stubEnv("ORZELL_GOOGLE_MEDIA_SYNC_ENABLED", "true");
    f.fetcher
      .mockResolvedValueOnce(Response.json(location))
      .mockResolvedValueOnce(
        Response.json({
          mediaItems: [
            {
              name: "accounts/100/locations/999/media/photo-1",
              mediaFormat: "PHOTO",
            },
          ],
        }),
      );
    await expect(photos()).rejects.toThrow("unavailable");
  });
});

describe("Google booking-link eligibility", () => {
  it("checks the managed location and uses only the provider's supported action types", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED", "true");
    f.fetcher
      .mockResolvedValueOnce(
        Response.json({
          locations: [{ name: "locations/200", title: "Salon" }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          placeActionTypeMetadata: [{ placeActionType: "APPOINTMENT" }],
          nextPageToken: "next",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          placeActionTypeMetadata: [{ placeActionType: "ONLINE_APPOINTMENT" }],
        }),
      );
    await expect(
      f.service.bookingEligibility(user, "business", "100", "200"),
    ).resolves.toEqual({
      businessId: "business",
      accountId: "100",
      locationId: "200",
      appointment: true,
      onlineAppointment: true,
    });
    const request = f.fetcher.mock.calls.at(-1)?.[0];
    expect(new URL(String(request)).searchParams.get("filter")).toBe(
      "location=locations/200",
    );
    expect(new URL(String(request)).searchParams.get("pageToken")).toBe("next");
    expect(f.resolve).not.toHaveBeenCalled();
  });

  it("rejects cross-location requests before calling Place Actions", async () => {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED", "true");
    f.fetcher.mockResolvedValueOnce(Response.json({ locations: [] }));
    await expect(
      f.service.bookingEligibility(user, "business", "100", "777"),
    ).rejects.toThrow("Google location could not be verified");
    expect(f.fetcher).toHaveBeenCalledTimes(1);
  });
});

describe("Google appointment link", () => {
  const approved = {
    accountId: "100",
    locationId: "200",
    serviceId: "service",
    approved: true,
    idempotencyKey: "appointment-link-01",
  } as const;
  const uri =
    "https://booking.example.test/discover/service?businessId=business&serviceId=service";
  const googleReceipt = {
    name: "locations/200/placeActionLinks/verified-link",
    placeActionType: "APPOINTMENT",
    uri,
  };
  function pilot() {
    const f = fixture();
    vi.stubEnv("ORZELL_GOOGLE_PLACE_ACTION_CREATE_ENABLED", "true");
    vi.stubEnv("ORZELL_GOOGLE_PLACE_ACTION_PILOT_BUSINESS_ID", "business");
    vi.stubEnv("ORZELL_GOOGLE_PLACE_ACTION_PILOT_LOCATION_ID", "200");
    vi.stubEnv("ORZELL_GOOGLE_BOOKING_ELIGIBILITY_ENABLED", "true");
    vi.stubEnv("ORZELL_EVERYWHERE_WEB_BOOKING_ENABLED", "business/service");
    f.fetcher
      .mockResolvedValueOnce(
        Response.json({
          locations: [{ name: "locations/200", title: "Branch" }],
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          placeActionTypeMetadata: [{ placeActionType: "APPOINTMENT" }],
        }),
      );
    return f;
  }
  it("blocks other tenants and locations before any Google request", async () => {
    const f = pilot();
    await expect(
      f.service.createAppointmentLink(user, "other", approved),
    ).rejects.toThrow("unavailable");
    await expect(
      f.service.createAppointmentLink(user, "business", {
        ...approved,
        locationId: "201",
      }),
    ).rejects.toThrow("unavailable");
    expect(f.fetcher).not.toHaveBeenCalled();
    expect(f.reserve).not.toHaveBeenCalled();
  });
  it("submits the approved canonical appointment link and stores the verified receipt", async () => {
    const f = pilot();
    f.fetcher.mockResolvedValueOnce(Response.json(googleReceipt));
    const receipt = {
      businessId: "business",
      accountId: "100",
      locationId: "200",
      serviceId: "service",
      linkId: "verified-link",
      state: "CREATED",
    };
    await expect(
      f.service.createAppointmentLink(user, "business", approved),
    ).resolves.toEqual(receipt);
    expect(f.resolve).toHaveBeenCalledWith({
      businessId: "business",
      serviceId: "service",
    });
    expect(f.audit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "GOOGLE_APPOINTMENT_LINK_DISPATCH_APPROVED",
      }),
    );
    expect(f.reserve).toHaveBeenCalledWith(
      {
        businessId: "business",
        actorId: "u1",
        operation: "GOOGLE_APPOINTMENT_LINK_V1",
      },
      approved.idempotencyKey,
      expect.stringContaining(uri),
    );
    const [url, options] = f.fetcher.mock.calls[2]!;
    expect(String(url)).toBe(
      "https://mybusinessplaceactions.googleapis.com/v1/locations/200/placeActionLinks",
    );
    expect(options?.method).toBe("POST");
    expect(JSON.parse(String(options?.body))).toEqual({
      uri,
      placeActionType: "APPOINTMENT",
    });
    expect(f.complete).toHaveBeenCalledWith("reservation", 201, receipt);
  });
  it("does not finalize an appointment link receipt from a different location", async () => {
    const f = pilot();
    f.fetcher.mockResolvedValueOnce(
      Response.json({
        ...googleReceipt,
        name: "locations/201/placeActionLinks/foreign",
      }),
    );
    await expect(
      f.service.createAppointmentLink(user, "business", approved),
    ).rejects.toThrow("unavailable");
    expect(f.complete).not.toHaveBeenCalled();
  });
});
