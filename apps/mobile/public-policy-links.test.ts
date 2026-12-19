import { describe, expect, it } from "vitest";
import { publicPolicyLinks } from "./public-policy-links";

describe("public policy links", () => {
  it("uses only the configured ORZELL customer host and fixed public paths", () => {
    expect(
      publicPolicyLinks("https://orzell.app/api").map(({ url }) => url),
    ).toEqual([
      "https://orzell.app/privacy",
      "https://orzell.app/terms",
      "https://orzell.app/data-deletion",
      "https://orzell.app/support",
    ]);
    expect(publicPolicyLinks("https://customer.orzell.app/api")[0]?.url).toBe(
      "https://customer.orzell.app/privacy",
    );
  });

  it("does not send users to isolated, malformed or unapproved origins", () => {
    for (const endpoint of [
      undefined,
      "http://orzell.app/api",
      "https://orzell.app.evil.example/api",
      "https://evilorzell.app/api",
      "https://user@orzell.app/api",
      "https://orzell.app:8443/api",
      "https://orzell.app/api?token=hidden",
      "https://orzell.app/api/other",
      "https://10.0.0.1:8443",
      "https://example.invalid/api",
      "https://orzell.app/api\n",
    ])
      expect(publicPolicyLinks(endpoint)).toEqual([]);
  });
});
