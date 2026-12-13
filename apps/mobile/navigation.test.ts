import { describe, expect, it } from "vitest";
import {
  connectionDestination,
  dailyDestinations,
  professionalDestinations,
  tabForScreen,
  tabs,
} from "./navigation";

describe("mobile workspace routes", () => {
  it("keeps every nested workspace route attached to a visible business tab", () => {
    const all = [...dailyDestinations, ...professionalDestinations];
    expect(all.map((entry) => entry.screen)).toEqual(
      expect.arrayContaining([
        "bookings",
        "customers",
        "setup",
        "inventory",
        "b2b",
        "insights",
      ]),
    );
    for (const entry of all)
      expect(
        tabs.business.some(
          ({ screen }) => screen === tabForScreen(entry.screen),
        ),
      ).toBe(true);
    expect(tabForScreen("consultation")).toBe("discover");
  });

  it("preserves provider workflow shortcuts and opens the relevant tool group", () => {
    expect(connectionDestination("bookings")).toEqual({ screen: "bookings" });
    expect(connectionDestination("b2b")).toEqual({ screen: "b2b" });
    expect(connectionDestination("finance")).toEqual({
      screen: "insights",
      section: "accounting",
    });
    expect(connectionDestination("assistant")).toEqual({
      screen: "insights",
      section: "growth",
    });
    expect(connectionDestination("growth")).toEqual({
      screen: "insights",
      section: "growth",
    });
  });
});
