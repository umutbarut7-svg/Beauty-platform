import { expect, it } from "vitest";
import { directions } from "./storefront.js";
it("uses only the published destination and keeps the default Google link", () => {
  const point = {
    latitude: 40.5,
    longitude: -73.75,
    origin: "private",
    businessId: "private",
    name: "private",
  };
  expect(directions(point)).toBe(
    "https://www.google.com/maps/dir/?api=1&destination=40.5%2C-73.75",
  );
  expect(directions(point, "apple")).toBe(
    "https://maps.apple.com/?daddr=40.5%2C-73.75",
  );
  expect(directions(point, "other" as never)).toBeNull();
});
it.each(["google", "apple"] as const)(
  "rejects invalid destinations before opening %s",
  (provider) => {
    for (const [latitude, longitude] of [
      [NaN, 1],
      [0, Infinity],
      [91, 0],
      [0, -181],
      ["1&x", 0],
    ] as const)
      expect(
        directions({ latitude: latitude as number, longitude }, provider),
      ).toBeNull();
  },
);
