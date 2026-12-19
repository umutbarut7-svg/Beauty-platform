import { expect, it } from "vitest";
import config from "./app.json";

it("restricts the iOS HTTP exception to development localhost", () => {
  expect(config.expo.ios.infoPlist.NSAppTransportSecurity).toEqual({
    NSAllowsArbitraryLoads: false,
    NSExceptionDomains: {
      localhost: { NSExceptionAllowsInsecureHTTPLoads: true },
    },
  });
});
