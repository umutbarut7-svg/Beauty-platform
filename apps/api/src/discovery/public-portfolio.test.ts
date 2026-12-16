import { expect, it } from "vitest";
import { publicPortfolio } from "./public-portfolio.js";
const work = ["https://www.instagram.com/p/Example123/"];
const approved = {
  portfolioLinks: work,
  portfolioApprovedAt: new Date("2026-12-16T12:00:00Z"),
  portfolioApprovedBy: "authorizer",
};
it("returns only permitted public links and never an approval identity", () => {
  expect(publicPortfolio(approved)).toEqual(work);
  expect(publicPortfolio({ ...approved, portfolioApprovedBy: null })).toEqual(
    [],
  );
  expect(publicPortfolio({ ...approved, portfolioApprovedAt: null })).toEqual(
    [],
  );
  expect(
    publicPortfolio({
      ...approved,
      portfolioLinks: [...work, "file:///private.jpg"],
    }),
  ).toEqual([]);
  expect(publicPortfolio({ ...approved, portfolioLinks: [] })).toEqual([]);
});
