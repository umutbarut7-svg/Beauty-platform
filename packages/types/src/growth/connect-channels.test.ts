import { expect, it } from "vitest";
import { connectChannel, connectChannels } from "./connect-channels.js";
import { sameServiceShare, serviceShareWebsiteLink } from "./service-share.js";

it("publishes only known manual channel placements and declines unknown channel ids", () => {
  expect(connectChannels.map(({ id }) => id)).toEqual([
    "INSTAGRAM",
    "TIKTOK",
    "GOOGLE",
    "WHATSAPP",
    "YOUTUBE",
  ]);
  for (const channel of connectChannels) {
    expect(channel.connection).toBe("MANUAL");
    expect(channel.placements.length).toBeGreaterThan(0);
    expect(connectChannel(channel.id)).toBe(channel);
  }
  expect(connectChannel("__proto__")).toBeNull();
});

it("requires a fresh approval when a verified link or its contents change", () => {
  const draft = {
    url: "https://links.orzell.app/discover/service?businessId=b&serviceId=c",
    published: {
      business: { id: "b", name: "Salon", timezone: "UTC" },
      service: {
        id: "c",
        name: "Saç kesimi",
        price: "100",
        currency: "TRY",
        durationMinutes: 30,
      },
      professionals: [],
      locations: [],
    },
  };
  expect(sameServiceShare(draft, { ...draft })).toBe(true);
  expect(
    sameServiceShare(draft, {
      ...draft,
      published: {
        ...draft.published,
        service: { ...draft.published.service, price: "110" },
      },
    }),
  ).toBe(false);
  expect(
    sameServiceShare(draft, { ...draft, url: draft.url + "&professionalId=p" }),
  ).toBe(false);
});

it("escapes the approved booking link and rejects foreign or non-service URLs", () => {
  const origin = "https://links.orzell.app";
  expect(
    serviceShareWebsiteLink(
      origin,
      origin + "/discover/service?businessId=b&serviceId=s",
    ),
  ).toBe(
    '<a href="https://links.orzell.app/discover/service?businessId=b&amp;serviceId=s">ORZELL’de randevu al</a>',
  );
  expect(() =>
    serviceShareWebsiteLink(
      origin,
      "https://foreign.example/discover/service?businessId=b&serviceId=s",
    ),
  ).toThrow();
  expect(() =>
    serviceShareWebsiteLink(origin, "javascript:alert(1)"),
  ).toThrow();
});
