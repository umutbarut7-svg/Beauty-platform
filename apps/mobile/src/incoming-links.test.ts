import { expect, it, vi } from "vitest";
import {
  browserServiceLink,
  nativeServiceTarget,
  subscribeServiceLinks,
} from "../incoming-links";
const origin = "https://share.example.test";
const link = (service: string) =>
  origin +
  "/discover/service?businessId=salon&professionalId=staff&serviceId=" +
  service;
function fixture() {
  let emit!: (e: { url: string }) => void;
  let start!: (url: string) => void;
  const ready = new Promise<string>((resolve) => {
    start = resolve;
  });
  const open = vi.fn(),
    remove = vi.fn();
  const close = subscribeServiceLinks(
    {
      getInitialURL: () => ready,
      addEventListener: (_, listener) => {
        emit = listener;
        return { remove };
      },
    },
    origin,
    open,
  );
  return { emit, start, ready, open, remove, close };
}
it("retains the exact cold-start target after an unrelated event", async () => {
  const f = fixture();
  f.emit({ url: "https://elsewhere.example/" });
  f.start(link("color"));
  await f.ready;
  expect(f.open.mock.calls).toEqual([
    [
      {
        target: {
          businessId: "salon",
          serviceId: "color",
          professionalId: "staff",
        },
        token: null,
      },
    ],
  ]);
});
it("prefers a warm link over a late launch URL and ignores events after cleanup", async () => {
  const f = fixture();
  f.emit({ url: link("cut") });
  f.start(link("color"));
  await f.ready;
  f.close();
  f.emit({ url: link("other") });
  expect(f.remove).toHaveBeenCalledOnce();
  expect(f.open.mock.calls).toEqual([
    [
      {
        target: {
          businessId: "salon",
          serviceId: "cut",
          professionalId: "staff",
        },
        token: null,
      },
    ],
  ]);
});

it("retains campaign attribution without accepting malformed or foreign links", async () => {
  const f = fixture();
  const token = "A".repeat(43);
  const campaign = link("color") + "&campaign=" + token;
  f.emit({ url: campaign + "&campaign=" + token });
  f.emit({
    url: campaign.replace("share.example.test", "foreign.example.test"),
  });
  f.emit({ url: link("color") + "&campaign=invalid" });
  expect(f.open).not.toHaveBeenCalled();

  f.start(campaign);
  await f.ready;
  expect(f.open.mock.calls).toEqual([
    [
      {
        target: {
          businessId: "salon",
          serviceId: "color",
          professionalId: "staff",
        },
        token,
      },
    ],
  ]);
});

it("uses the browser-only booking route with the original campaign and service", () => {
  const token = "A".repeat(43);
  const url = new URL(
    browserServiceLink(origin, {
      target: {
        businessId: "salon",
        serviceId: "color",
        professionalId: "staff",
      },
      token,
    }),
  );
  expect(url.origin).toBe(origin);
  expect(url.pathname).toBe("/book/service");
  expect(Object.fromEntries(url.searchParams)).toEqual({
    businessId: "salon",
    serviceId: "color",
    professionalId: "staff",
    campaign: token,
  });
});

it("opens only an exact non-campaign service publication in native booking", () => {
  const target = {
    businessId: "salon",
    serviceId: "color",
    professionalId: "staff",
  };
  const publication = {
    business: { id: "salon", name: "Salon", timezone: "UTC" },
    service: {
      id: "color",
      name: "Color",
      price: "100",
      currency: "TRY",
      durationMinutes: 30,
    },
    locations: [{ id: "branch", name: "Branch" }],
    professionals: [
      { id: "staff", displayName: "Staff", price: "100", durationMinutes: 30 },
    ],
  };
  expect(nativeServiceTarget({ target, token: null }, publication)).toEqual(
    target,
  );
  expect(
    nativeServiceTarget({ target, token: "A".repeat(43) }, publication),
  ).toBeNull();
  expect(
    nativeServiceTarget(
      { target, token: null },
      { ...publication, professionals: [] },
    ),
  ).toBeNull();
  expect(
    nativeServiceTarget(
      { target: { ...target, serviceId: "foreign" }, token: null },
      publication,
    ),
  ).toBeNull();
});
