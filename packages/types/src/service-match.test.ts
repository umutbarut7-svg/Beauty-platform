import { describe, it, expect, vi } from "vitest";
import {
  serviceMatchRequest,
  parseServiceMatches,
  readServiceMatches,
  readMatchPublication,
  matchBookingPath,
  filterPublicationByCity,
} from "./service-match.js";
const input = { service: "Saç bakımı", city: "", verifiedOnly: true };
const service = {
  id: "s",
  name: "Saç bakımı",
  price: "100.00",
  currency: "TRY",
  durationMinutes: 30,
};
const business = {
  businessId: "b",
  name: "Salon",
  city: "İstanbul",
  verified: true,
  services: [service],
  professionals: [{ id: "unrelated", displayName: "Unrelated" }],
};
const raw = {
  provider: "DATABASE",
  fallbackUsed: false,
  meta: { noMatch: false, availabilityEvaluated: false },
  items: [business],
  nextCursor: null,
};
const published = {
  business: { id: "b", name: "Salon", timezone: "Europe/Istanbul" },
  service,
  locations: [{ id: "l", name: "Main" }],
  professionals: [
    { id: "p", displayName: "Expert", price: "120", durationMinutes: 40 },
  ],
};
describe("service discovery and exact professional handoff", () => {
  it("sends only bounded explicit service criteria", async () => {
    const request = vi.fn().mockResolvedValue(raw);
    const result = await readServiceMatches({ request }, input);
    expect(request).toHaveBeenCalledWith("/discovery/match", "POST", {
      source: "TEXT",
      entityType: "SERVICE",
      service: "saç bakımı",
      verifiedOnly: true,
      sort: "RELEVANCE",
      limit: 20,
    });
    expect(result.items[0]).not.toHaveProperty("professionals");
    expect(() => serviceMatchRequest({ ...input, service: " " })).toThrow();
  });
  it("accepts ASCII service spelling and retains the published name", () => {
    expect(
      parseServiceMatches(raw, { ...input, service: "SAC BAKIMI" }).items[0]
        ?.services,
    ).toEqual([service]);
  });
  it("rejects foreign service, unverified business and fallback response", () => {
    expect(() =>
      parseServiceMatches(
        {
          ...raw,
          items: [{ ...business, services: [{ ...service, name: "Manikür" }] }],
        },
        input,
      ),
    ).toThrow();
    expect(() =>
      parseServiceMatches(
        { ...raw, items: [{ ...business, verified: false }] },
        input,
      ),
    ).toThrow();
    expect(() =>
      parseServiceMatches({ ...raw, fallbackUsed: true }, input),
    ).toThrow();
  });
  it("revalidates the chosen professional and carries the selected city", async () => {
    const selected = {
      ...published,
      locations: [
        { id: "local", name: "Kadıköy", city: "İstanbul" },
        { id: "other", name: "Merkez", city: "Kocaeli" },
      ],
    };
    const request = vi.fn().mockResolvedValue(selected);
    const match = parseServiceMatches(raw, input).items[0]!;
    const result = await readMatchPublication({ request }, match, "s", {
      city: " ISTANBUL ",
      professionalId: "p",
    });
    expect(request).toHaveBeenCalledExactlyOnceWith(
      "/discovery/shared-service?businessId=b&serviceId=s&professionalId=p&city=ISTANBUL",
    );
    expect(result.locations).toEqual([selected.locations[0]]);
    await expect(
      readMatchPublication({ request }, match, "s", {
        city: "ISTANBUL",
        professionalId: "unrelated",
      }),
    ).rejects.toThrow("Publication");
  });
  it("only routes professionals in a fresh exact public service projection", async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce(published)
      .mockResolvedValueOnce({
        ...published,
        business: { ...published.business, id: "other" },
      });
    const match = parseServiceMatches(raw, input).items[0]!;
    const current = await readMatchPublication({ request }, match, "s");
    expect(matchBookingPath(current, "p")).toBe(
      "/discover/service?businessId=b&serviceId=s&professionalId=p",
    );
    expect(() => matchBookingPath(current, "unrelated")).toThrow();
    await expect(readMatchPublication({ request }, match, "s")).rejects.toThrow(
      "Publication",
    );
    await expect(
      readMatchPublication({ request }, match, "foreign"),
    ).rejects.toThrow("selection");
  });
});

it("keeps only published branches in the selected city across the booking handoff", () => {
  const published = {
    business: { id: "b", name: "Salon", timezone: "Europe/Istanbul" },
    service,
    professionals: [],
    locations: [
      { id: "west", name: "Batı", city: "İstanbul" },
      { id: "east", name: "Doğu", city: "Kocaeli" },
      { id: "legacy", name: "Eski" },
    ],
  };
  expect(
    filterPublicationByCity(published, " ISTANBUL ").locations.map((l) => l.id),
  ).toEqual(["west"]);
  expect(filterPublicationByCity(published, " ").locations).toHaveLength(3);
  expect(filterPublicationByCity(published, "Ankara").locations).toEqual([]);
});
